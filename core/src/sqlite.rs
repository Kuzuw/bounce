//! Küçük bir SQLite dosyası yazar. Tarayıcılar geçmişi başka tarayıcının SQLite dosyasından
//! alır, başka yolu yoktur; bunun için bütün bir veritabanı motoru taşımaya gerek yok.
//! Yalnızca yazar, dizin (index) kurmaz. Biçim: https://sqlite.org/fileformat2.html

const PAGE: usize = 4096;
/// Bir satırın sayfaya sığan en büyük hâli; taşma sayfası yazılmaz.
const ROW: usize = PAGE - 35;

#[derive(Clone, Debug)]
pub enum Value {
    Null,
    Number(i64),
    Text(String),
}

pub struct Table<'a> {
    pub name: &'a str,
    /// `CREATE TABLE` cümlesinin kendisi.
    pub sql: &'a str,
    /// Satır numaraları 1'den başlar. `INTEGER PRIMARY KEY` sütunu `Null` yazılır.
    pub rows: Vec<Vec<Value>>,
}

/// Değişken uzunluklu sayı: yedişer bit, büyüğü başta.
fn varint(value: u64, out: &mut Vec<u8>) {
    if value >> 56 != 0 {
        // Dokuzuncu baytın sekiz biti de sayıdır.
        out.extend((1..9).rev().map(|i| (value >> (7 * i + 1)) as u8 | 0x80));
        out.push(value as u8);
        return;
    }
    let size = (1..8).find(|size| value >> (7 * size) == 0).unwrap_or(8);
    out.extend((1..size).rev().map(|i| (value >> (7 * i)) as u8 | 0x80));
    out.push(value as u8 & 0x7f);
}

fn record(row: &[Value]) -> Vec<u8> {
    let (mut kinds, mut body) = (Vec::new(), Vec::new());
    for value in row {
        match value {
            Value::Null => kinds.push(0),
            Value::Number(number) => {
                let sizes = [(1, 1), (2, 2), (3, 3), (4, 4), (6, 5), (8, 6)];
                let fits = |bytes: usize| {
                    let spare = 64 - 8 * bytes as u32;
                    (number << spare) >> spare == *number
                };
                let (bytes, kind) = sizes.into_iter().find(|(b, _)| fits(*b)).unwrap_or((8, 6));
                kinds.push(kind);
                body.extend(&number.to_be_bytes()[8 - bytes..]);
            }
            Value::Text(text) => {
                varint(13 + 2 * text.len() as u64, &mut kinds);
                body.extend(text.as_bytes());
            }
        }
    }
    // Başlığın boyu kendini de sayar.
    let mut head = Vec::new();
    let size = kinds.len() + if kinds.len() < 127 { 1 } else { 2 };
    varint(size as u64, &mut head);
    [head, kinds, body].concat()
}

/// B-ağacı sayfası. `right`: ara sayfanın en sağdaki çocuğu, yaprakta yok. `skip`: dosya başlığı.
fn page(cells: &[Vec<u8>], right: Option<u32>, skip: usize) -> Vec<u8> {
    let mut page = vec![0; PAGE];
    let head = if right.is_some() { 12 } else { 8 };
    let (mut end, mut slot) = (PAGE, skip + head);
    for cell in cells {
        end -= cell.len();
        page[end..end + cell.len()].copy_from_slice(cell);
        page[slot..slot + 2].copy_from_slice(&(end as u16).to_be_bytes());
        slot += 2;
    }
    page[skip] = if right.is_some() { 5 } else { 13 };
    page[skip + 3..skip + 5].copy_from_slice(&(cells.len() as u16).to_be_bytes());
    page[skip + 5..skip + 7].copy_from_slice(&(end as u16).to_be_bytes());
    if let Some(right) = right {
        page[skip + 8..skip + 12].copy_from_slice(&right.to_be_bytes());
    }
    page
}

/// Tabloyu sayfalara böler, kök sayfanın numarasını verir. Sayfa numaraları 1'den başlar.
fn tree(rows: &[Vec<Value>], pages: &mut Vec<Vec<u8>>) -> u32 {
    let mut add = |page: Vec<u8>| {
        pages.push(page);
        pages.len() as u32
    };
    // Her katın sayfaları: (numarası, içindeki son satır).
    let mut level: Vec<(u32, u64)> = Vec::new();
    let (mut cells, mut used) = (Vec::new(), 8);
    let mut last = 0;
    for (row, id) in rows.iter().zip(1u64..) {
        let body = record(row);
        // Sığmayan satır atlanır; çağıran zaten kısaltmış olmalı.
        if body.len() > ROW {
            continue;
        }
        let mut cell = Vec::new();
        varint(body.len() as u64, &mut cell);
        varint(id, &mut cell);
        cell.extend(body);
        if used + cell.len() + 2 > PAGE {
            level.push((add(page(&cells, None, 0)), last));
            cells.clear();
            used = 8;
        }
        used += cell.len() + 2;
        cells.push(cell);
        last = id;
    }
    level.push((add(page(&cells, None, 0)), last));
    // Ara sayfada en az iki çocuk olmalı; sona tek kalan, öncekinden bir tane alır.
    const WIDE: usize = 200;
    while level.len() > 1 {
        let mut next = Vec::new();
        let mut rest = level.as_slice();
        while !rest.is_empty() {
            let take = match rest.len() {
                left if left == WIDE + 1 => WIDE - 1,
                left => left.min(WIDE),
            };
            let (mine, others) = rest.split_at(take);
            rest = others;
            let (right, before) = mine.split_last().expect("en az iki çocuk");
            let cells = before.iter().map(|(child, last)| {
                let mut cell = child.to_be_bytes().to_vec();
                varint(*last, &mut cell);
                cell
            });
            let cells: Vec<_> = cells.collect();
            next.push((add(page(&cells, Some(right.0), 0)), right.1));
        }
        level = next;
    }
    level[0].0
}

/// Dosyanın bütün baytları. Tablo sayısı azdır, hepsinin tanımı ilk sayfaya sığmalıdır.
pub fn file(tables: &[Table]) -> Vec<u8> {
    let mut pages = vec![Vec::new()];
    let mut schema = Vec::new();
    for (table, id) in tables.iter().zip(1u64..) {
        let root = tree(&table.rows, &mut pages);
        let text = |text: &str| Value::Text(text.into());
        let body = record(&[
            text("table"),
            text(table.name),
            text(table.name),
            Value::Number(root.into()),
            text(table.sql),
        ]);
        let mut cell = Vec::new();
        varint(body.len() as u64, &mut cell);
        varint(id, &mut cell);
        cell.extend(body);
        schema.push(cell);
    }
    let count = pages.len() as u32;
    let mut first = page(&schema, None, 100);
    first[..16].copy_from_slice(b"SQLite format 3\0");
    first[16..18].copy_from_slice(&(PAGE as u16).to_be_bytes());
    // Yazma ve okuma biçimi, sayfa sonunda ayrılan yer, sabit oranlar.
    first[18..24].copy_from_slice(&[1, 1, 0, 64, 32, 32]);
    // (yer, değer): değişiklik sayacı, sayfa sayısı, şema sayacı ve biçimi, UTF-8, sürüm.
    for (at, value) in [
        (24, 1),
        (28, count),
        (40, 1),
        (44, 4),
        (56, 1),
        (92, 1),
        (96, 3_045_000),
    ] {
        first[at..at + 4].copy_from_slice(&u32::to_be_bytes(value));
    }
    pages[0] = first;
    pages.concat()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn number(bytes: &[u8]) -> (u64, usize) {
        let mut value = 0;
        for (at, byte) in bytes.iter().enumerate() {
            if at == 8 {
                return ((value << 8) | u64::from(*byte), 9);
            }
            value = (value << 7) | u64::from(byte & 0x7f);
            if byte & 0x80 == 0 {
                return (value, at + 1);
            }
        }
        panic!("yarım sayı");
    }

    #[test]
    fn numbers_survive_the_round_trip() {
        for shift in 0..64 {
            for value in [1u64 << shift, (1 << shift) - 1, u64::MAX >> shift] {
                let mut bytes = Vec::new();
                varint(value, &mut bytes);
                assert_eq!(number(&bytes), (value, bytes.len()), "{value}");
            }
        }
    }

    #[test]
    fn small_numbers_take_little_room() {
        let size = |value| record(&[Value::Number(value)]).len() - 2;
        let sizes = [0, -128, 128, -32_769, 8_388_608, 1 << 31, 1 << 47, i64::MIN].map(size);
        assert_eq!(sizes, [1, 1, 2, 3, 4, 6, 8, 8]);
    }

    /// Ağacı baştan sona dolaşır, satır numaralarını verir.
    fn walk(file: &[u8], root: usize, found: &mut Vec<u64>) {
        let page = &file[(root - 1) * PAGE..root * PAGE];
        let cells = usize::from(u16::from_be_bytes([page[3], page[4]]));
        let inner = page[0] == 5;
        assert!(inner || page[0] == 13);
        assert!(!inner || cells > 0);
        for i in 0..cells {
            let slot = if inner { 12 } else { 8 } + 2 * i;
            let at = usize::from(u16::from_be_bytes([page[slot], page[slot + 1]]));
            if inner {
                let child = u32::from_be_bytes(page[at..at + 4].try_into().unwrap());
                walk(file, child as usize, found);
                assert_eq!(found.last(), Some(&number(&page[at + 4..]).0));
            } else {
                let (_, size) = number(&page[at..]);
                found.push(number(&page[at + size..]).0);
            }
        }
        if inner {
            let right = u32::from_be_bytes(page[8..12].try_into().unwrap());
            walk(file, right as usize, found);
        }
    }

    #[test]
    fn every_row_is_reachable_in_order() {
        // 201 yaprak: sona tek çocuk kalmaması gereken sınır da denenir.
        for count in [0, 1, 9, 200, 201, 202, 401, 45_000] {
            let wide = if count == 45_000 { 1000 } else { 4000 };
            let rows = vec![vec![Value::Text("x".repeat(wide))]; count];
            let made = file(&[Table {
                name: "t",
                sql: "CREATE TABLE t(a TEXT)",
                rows,
            }]);
            assert_eq!(made.len() % PAGE, 0);
            // Tek tablonun kökü en son yazılan sayfadır.
            let mut found = Vec::new();
            walk(&made, made.len() / PAGE, &mut found);
            assert!(found.into_iter().eq(1..=count as u64), "{count}");
        }
    }
}
