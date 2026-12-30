//! Kelimeyi sese harf harf oturtma. Harf kulağı her 20 milisaniyede hangi harfin duyulduğunu
//! söyler; burada bilinen söz o çizelgeden en olası yolla geçirilir. Sözü bulan başkasıdır
//! (söz motoru ya da kullanıcı), burası yalnızca "ne zaman" sorusunu yanıtlar.

use std::collections::HashMap;

use crate::words::Word;

/// Çizelgenin bir karesi.
pub const FRAME: f64 = 0.02;

/// Kare kare harf olasılıkları.
pub struct Letters {
    columns: HashMap<char, usize>,
    width: usize,
    /// Log olasılık, binde bir. İlk sütun sessizliktir.
    table: Vec<i16>,
}

impl Letters {
    /// `harf` programının çıktısı; biçimi scripts/harf/harf.cpp anlatır.
    pub fn read(bytes: &[u8]) -> Option<Self> {
        let rest = bytes.strip_prefix(b"HARF1")?;
        let number = |at: usize| {
            let four = rest.get(at * 4..at * 4 + 4)?;
            Some(u32::from_le_bytes(four.try_into().ok()?))
        };
        let (frames, width) = (number(0)? as usize, number(1)? as usize);
        let body = rest.get((2 + width) * 4..)?;
        if width < 2 || body.len() != frames.checked_mul(width)?.checked_mul(2)? {
            return None;
        }
        let columns = (1..width)
            .filter_map(|column| Some((char::from_u32(number(2 + column)?)?, column)))
            .collect();
        let table = body
            .chunks_exact(2)
            .map(|two| i16::from_le_bytes([two[0], two[1]]))
            .collect();
        Some(Self {
            columns,
            width,
            table,
        })
    }

    pub fn seconds(&self) -> f64 {
        (self.table.len() / self.width) as f64 * FRAME
    }

    /// Sözdeki bütün harfler çizelgede var mı? Yoksa ses o harflerle yeniden dinlenmeli.
    pub fn covers(&self, text: &str) -> bool {
        spelling(text, false)
            .filter(|letter| letter.is_alphabetic())
            .all(|letter| self.columns.contains_key(&letter))
    }

    fn heard(&self, frame: usize, column: usize) -> f32 {
        f32::from(self.table[frame * self.width + column]) * 1e-3
    }
}

/// Modelin yazımı: küçük harf. Türkçede I küçülünce ı olur.
pub fn spelling(text: &str, turkish: bool) -> impl Iterator<Item = char> + '_ {
    text.chars()
        .flat_map(move |letter| match letter {
            'İ' => 'i'.to_lowercase(),
            'I' if turkish => 'ı'.to_lowercase(),
            '’' => '\''.to_lowercase(),
            other => other.to_lowercase(),
        })
        // Şapkalı küçültmeden artan birleşen nokta harf değildir.
        .filter(|letter| *letter != '\u{307}')
}

/// Sütun numarası; `None` iki kelimenin arasıdır.
struct Symbol {
    column: usize,
    word: Option<usize>,
    from: usize,
    to: usize,
    /// Kelimenin ilk harfiyse (söylendiği sanılan kare, bir kare uzaklaşmanın bedeli).
    lean: Option<(usize, f32)>,
}

/// Kelime söylendiği sanılan yerden bu kadar uzaklaşınca bedel başlar (kare).
const SLACK: usize = 15;
/// Ses iki yer arasında kararsızsa eldeki kaba zaman belirler: saniye başına bedel. Harfler
/// açıkça başka yerdeyse bu bedel onların yanında küçüktür.
const LEAN: f32 = 4.0;

impl Symbol {
    fn pull(&self, at: usize) -> f32 {
        self.lean.map_or(0.0, |(place, weight)| {
            weight * at.abs_diff(place).saturating_sub(SLACK) as f32
        })
    }
}

/// Kelimeleri sese oturtur. Her kelime şimdiki yerinden en çok `reach` saniye uzaklaşabilir.
/// Kelimeler söyleniş sırasında olmalı. Oturtulamazsa (`false`) hiçbirine dokunulmaz.
pub fn align(letters: &Letters, words: &mut [Word], reach: f64, turkish: bool) -> bool {
    let frames = letters.table.len() / letters.width;
    let frame = |at: f64| ((at / FRAME).max(0.0) as usize).min(frames.saturating_sub(1));
    let space = letters.columns.get(&' ').copied();
    let mut symbols: Vec<Symbol> = Vec::new();
    for (index, word) in words.iter().enumerate() {
        let (from, to) = (frame(word.start - reach), frame(word.end + reach));
        let mut fresh = true;
        for letter in spelling(&word.text, turkish) {
            let Some(&column) = letters.columns.get(&letter) else {
                continue;
            };
            let opening = std::mem::take(&mut fresh);
            if opening {
                if let (Some(column), Some(last)) = (space, symbols.last()) {
                    symbols.push(Symbol {
                        column,
                        word: None,
                        from: last.from.min(from),
                        to: last.to.max(to),
                        lean: None,
                    });
                }
            }
            symbols.push(Symbol {
                column,
                word: Some(index),
                from,
                to,
                lean: opening.then(|| {
                    let weight = LEAN * FRAME as f32 * word.sure.clamp(0.0, 1.0);
                    (frame(word.start), weight)
                }),
            });
        }
    }
    if symbols.is_empty() || frames == 0 {
        return false;
    }
    // Sınırlar geriye gitmez; motorun ara sıra karışan zamanları yolu tıkamaz.
    for i in 1..symbols.len() {
        symbols[i].to = symbols[i].to.max(symbols[i - 1].to);
    }
    for i in (1..symbols.len()).rev() {
        symbols[i - 1].from = symbols[i - 1].from.min(symbols[i].from);
    }

    // Durumlar: sessizlik, harf, sessizlik, harf, … sessizlik.
    let count = symbols.len() * 2 + 1;
    let opens = |state: usize| symbols[(state / 2).min(symbols.len() - 1)].from;
    let closes = |state: usize| {
        if state % 2 == 1 {
            symbols[state / 2].to
        } else {
            // Kelimeden sonraki sessizlik, sıradaki kelime gelene kadar sürebilir.
            symbols[(state / 2).min(symbols.len() - 1)].to
        }
    };
    let (first, last) = (symbols[0].from, symbols[symbols.len() - 1].to);
    let never = f32::MIN / 4.0;
    let (mut low, mut high) = (0usize, 0usize);
    // Her karede açık olan durumlar ve hangisinden gelindiği (0: aynısı, 1: önceki, 2: iki önceki).
    let mut steps: Vec<(usize, Vec<u8>)> = Vec::with_capacity(last + 1 - first);
    let mut score: Vec<f32> = Vec::new();
    for t in first..=last {
        let (old_low, old) = (low, std::mem::take(&mut score));
        while high < count && opens(high) <= t {
            high += 1;
        }
        while low + 1 < high && closes(low) < t {
            low += 1;
        }
        let before = |state: usize| {
            state
                .checked_sub(old_low)
                .and_then(|at| old.get(at))
                .copied()
                .unwrap_or(never)
        };
        let mut back = Vec::with_capacity(high - low);
        for state in low..high {
            let letter = state % 2 == 1;
            let column = if letter { symbols[state / 2].column } else { 0 };
            // Harfe girerken kaba yerinden ne kadar uzak olduğu da sayılır.
            let pull = if letter {
                symbols[state / 2].pull(t)
            } else {
                0.0
            };
            let (mut best, mut from) = if t == first {
                (if state <= 1 { -pull } else { never }, 0)
            } else {
                (before(state), 0)
            };
            if t > first && state >= 1 && before(state - 1) - pull > best {
                (best, from) = (before(state - 1) - pull, 1);
            }
            // Aynı harf arka arkaya geliyorsa arada sessizlik şarttır.
            if t > first
                && letter
                && state >= 3
                && symbols[state / 2 - 1].column != column
                && before(state - 2) - pull > best
            {
                (best, from) = (before(state - 2) - pull, 2);
            }
            score.push(if best <= never {
                never
            } else {
                best + letters.heard(t, column)
            });
            back.push(from);
        }
        steps.push((low, back));
    }
    let end = |state: usize| {
        state
            .checked_sub(low)
            .and_then(|at| score.get(at))
            .copied()
            .unwrap_or(never)
    };
    let mut state = if end(count - 1) > end(count - 2) {
        count - 1
    } else {
        count - 2
    };
    if end(state) <= never {
        return false;
    }

    let mut spans: Vec<Option<(usize, usize)>> = vec![None; words.len()];
    for (offset, (low, back)) in steps.iter().enumerate().rev() {
        if state % 2 == 1 {
            if let Some(word) = symbols[state / 2].word {
                let t = first + offset;
                let span = spans[word].get_or_insert((t, t + 1));
                span.0 = t;
            }
        }
        state -= usize::from(back[state - low]);
    }
    let mut free = 0.0f64;
    for i in 0..words.len() {
        match spans[i] {
            Some((from, to)) => {
                words[i].start = from as f64 * FRAME;
                words[i].end = to as f64 * FRAME;
            }
            // Rakam gibi harfi olmayan kelime komşularının arasında kalır.
            None => {
                let next = spans[i + 1..].iter().flatten().next();
                let until = next.map_or(f64::MAX, |span| span.0 as f64 * FRAME);
                let long = (words[i].end - words[i].start).max(0.05);
                words[i].start = words[i].start.max(free).min((until - 0.05).max(free));
                words[i].end = (words[i].start + long).min(until.max(words[i].start + 0.05));
            }
        }
        free = words[i].end;
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Verilen anlarda verilen harflerin duyulduğu çizelge.
    fn heard(seconds: f64, notes: &[(f64, char)]) -> Letters {
        let codes: Vec<char> = "\0 abcçdefgğhıijklmnoöprsştuüvyz'".chars().collect();
        let frames = (seconds / FRAME) as usize;
        let mut bytes = b"HARF1".to_vec();
        bytes.extend((frames as u32).to_le_bytes());
        bytes.extend((codes.len() as u32).to_le_bytes());
        for code in &codes {
            bytes.extend((*code as u32).to_le_bytes());
        }
        for frame in 0..frames {
            let now = notes
                .iter()
                .find(|(at, _)| (at / FRAME).round() as usize == frame)
                .map_or('\0', |(_, letter)| *letter);
            for code in &codes {
                bytes.extend(if *code == now { -50i16 } else { -9000 }.to_le_bytes());
            }
        }
        Letters::read(&bytes).expect("çizelge okunur")
    }

    fn word(text: &str, start: f64, end: f64) -> Word {
        Word {
            text: text.into(),
            start,
            end,
            sure: 0.9,
            maybe: Vec::new(),
        }
    }

    #[test]
    fn words_move_to_where_their_letters_are_heard() {
        let song = heard(
            6.0,
            &[
                (1.0, 'o'),
                (1.1, 'l'),
                (1.2, 'd'),
                (1.3, 'u'),
                (1.4, 'm'),
                (1.6, ' '),
                (2.0, 'b'),
                (2.1, 'e'),
                (2.2, 'n'),
                (2.4, ' '),
                (4.0, 'a'),
                (4.1, 'n'),
                (4.2, 'n'),
                (4.3, 'e'),
            ],
        );
        let mut words = vec![
            word("Oldum,", 0.6, 1.1),
            word("BEN", 1.7, 1.9),
            word("anne", 3.5, 3.9),
        ];
        assert!(align(&song, &mut words, 1.0, true));
        let starts: Vec<f64> = words.iter().map(|word| word.start).collect();
        for (start, truth) in starts.iter().zip([1.0, 2.0, 4.0]) {
            assert!((start - truth).abs() < 0.021, "{starts:?}");
        }
        assert!((words[0].end - 1.42).abs() < 0.021, "{words:?}");
        assert_eq!(words[0].text, "Oldum,");
    }

    #[test]
    fn a_word_never_leaves_its_reach() {
        let song = heard(9.0, &[(1.0, 'e'), (1.1, 'v'), (7.0, 'e'), (7.1, 'v')]);
        let mut words = vec![word("ev", 6.6, 6.9)];
        assert!(align(&song, &mut words, 0.8, true));
        assert!((words[0].start - 7.0).abs() < 0.021, "{words:?}");
    }

    #[test]
    fn a_tie_goes_to_the_place_it_was_heard() {
        // "ev" iki yerde de aynı açıklıkta; kaba zaman ikincisine yakın.
        let song = heard(9.0, &[(3.0, 'e'), (3.1, 'v'), (6.0, 'e'), (6.1, 'v')]);
        let mut words = vec![word("ev", 5.2, 5.6)];
        assert!(align(&song, &mut words, 4.0, true));
        assert!((words[0].start - 6.0).abs() < 0.021, "{words:?}");
        let mut words = vec![word("ev", 3.7, 3.9)];
        assert!(align(&song, &mut words, 4.0, true));
        assert!((words[0].start - 3.0).abs() < 0.021, "{words:?}");
    }

    #[test]
    fn capital_i_is_dotless_only_in_turkish() {
        assert_eq!(spelling("IŞIK İz", true).collect::<String>(), "ışık iz");
        assert_eq!(spelling("I’m İ", false).collect::<String>(), "i'm i");
    }

    #[test]
    fn numbers_stay_between_their_neighbours() {
        let song = heard(6.0, &[(1.0, 'a'), (1.1, 'n'), (3.0, 'y'), (3.1, 'a')]);
        let mut words = vec![
            word("an", 0.8, 1.0),
            word("24", 1.1, 1.6),
            word("ya", 2.8, 3.0),
        ];
        assert!(align(&song, &mut words, 1.0, true));
        assert!(
            words[1].start >= words[0].end && words[1].end <= words[2].start,
            "{words:?}"
        );
    }

    #[test]
    fn broken_tables_are_refused() {
        assert!(Letters::read(b"").is_none());
        assert!(Letters::read(b"HARF1\x01\0\0\0\xff\xff\xff\xff").is_none());
        let song = heard(1.0, &[]);
        assert!(!align(&song, &mut [word("123", 0.1, 0.2)], 1.0, true));
        assert!(song.covers("çığ, 12!") && !song.covers("вода"));
    }
}
