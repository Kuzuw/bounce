//! Şarkı sözlerini bu bilgisayarda çıkarma: önce vokal beatten ayrılır, sonra parça
//! parça dinlenir, en son kelimeler vokale oturtulur. Motorlar kurulumla gelir, modeller
//! ilk kullanımda bir kez iner. Ses hiçbir yere gönderilmez.

use std::{
    collections::HashMap,
    ffi::OsString,
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Mutex,
    time::{Duration, Instant},
};

use bounce_core::{
    cut::Region,
    letters::{align, Letters},
    render::wav,
    repeat::{twins, unite},
    resample::resample,
    stems::{four, separate},
    words::{
        agree, audible, hold, invented, join, lay, pieces, place, rows, scrub, settle, sung, vote,
        Token, Word,
    },
    Audio,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::audio::{decode, Cache};

pub(crate) struct Model {
    pub file: &'static str,
    /// Eğik çizgiyle bitiyorsa dosya adı eklenir; bitmiyorsa adresin tamamıdır.
    pub source: &'static str,
    pub sha256: &'static str,
    pub megabytes: u32,
}

/// Mel-Band RoFormer (Kimberley Jensen, MIT): vokali beatten ayırır.
const SPLITTER: Model = Model {
    file: "mel_band_roformer_kim-0.2B-v1.0-F16.gguf",
    source: "https://huggingface.co/thepatch/mel-band-roformer-kim-GGUF/resolve/main/",
    sha256: "096e097b66367654c9b909979a55cf873a7a4d784f4599d4754ff420492ee139",
    megabytes: 457,
};
/// Davulu, bası ve melodiyi ayırır. Ekran kartı olmayan bilgisayarda vokali de o ayırır:
/// işlemcide yirmi kat hızlı, vokali biraz daha kirli (HTDemucs, Meta, MIT).
const LIGHT_SPLITTER: Model = Model {
    file: "htdemucs-42M-v1.0-F16.gguf",
    source: "https://huggingface.co/thepatch/htdemucs-GGUF/resolve/main/",
    sha256: "0531c009533f69d292f71263815d447ce23224062fbf6335db19d3577efb87c7",
    megabytes: 105,
};
const WHISPER: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/";
const LARGE: Model = Model {
    file: "ggml-large-v3-q5_0.bin",
    source: WHISPER,
    sha256: "d75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1",
    megabytes: 1081,
};
const TURBO: Model = Model {
    file: "ggml-large-v3-turbo-q5_0.bin",
    source: WHISPER,
    sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
    megabytes: 574,
};
const SMALL: Model = Model {
    file: "ggml-small-q5_1.bin",
    source: WHISPER,
    sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
    megabytes: 190,
};

/// Harf kulağı: hangi anda hangi harfin duyulduğunu söyler, kelimeler onunla sese oturur
/// (Omnilingual ASR 300M CTC, Meta, Apache 2.0; ONNX hâli k2-fsa'dan).
const HARF: Model = Model {
    file: "harf-omnilingual-300m-ctc-int8.onnx",
    source: "https://huggingface.co/csukuangfj/sherpa-onnx-omnilingual-asr-1600-languages-300M-ctc-int8-2025-11-12/resolve/main/model.int8.onnx",
    sha256: "e7c4e54ee4c4c47829cc6667d5d00ed8ea7bef1dcfeef0fce766f77752a2726c",
    megabytes: 365,
};
/// Modelin harfleri: satır başına "Unicode değeri, modeldeki numarası".
const ALPHABET: &str = include_str!("../../scripts/harf/harfler.txt");

struct Quality {
    id: &'static str,
    ear: &'static Model,
    /// Kelime zamanlarının hangi iç bölümden okunacağı modele göre değişir.
    timing: &'static str,
    split: bool,
}

const QUALITIES: [Quality; 3] = [
    Quality {
        id: "usta",
        ear: &LARGE,
        timing: "large.v3",
        split: true,
    },
    Quality {
        id: "denge",
        ear: &TURBO,
        timing: "large.v3.turbo",
        split: true,
    },
    Quality {
        id: "hizli",
        ear: &SMALL,
        timing: "small",
        split: false,
    },
];

impl Quality {
    fn find(id: &str) -> Result<&'static Self, String> {
        let found = QUALITIES.iter().find(|quality| quality.id == id);
        found.ok_or_else(|| "Bilinmeyen kalite".to_string())
    }

    fn models(&self) -> Vec<&'static Model> {
        if self.split {
            vec![&SPLITTER, self.ear, &HARF]
        } else {
            vec![self.ear]
        }
    }
}

/// Çalışan alt süreç (indirme veya çözümleme); aynı anda yalnızca bir tane.
#[derive(Default)]
pub struct Job {
    child: Mutex<Option<Child>>,
    state: Mutex<Work>,
}

#[derive(Default, PartialEq)]
enum Work {
    #[default]
    Idle,
    Busy,
    Stopping,
}

pub(crate) const STOPPED: &str = "Durduruldu";
/// Motor ekran kartı bulamayıp işlemciye geçti; ağır modelle saatler sürer.
const NO_CARD: &str = "Ekran kartı yok";

/// İş bitince ya da hata verince kendiliğinden boşa çıkar.
pub(crate) struct Busy<'a>(&'a Job);

impl Job {
    pub(crate) fn begin(&self) -> Result<Busy<'_>, String> {
        let mut state = self.state.lock().unwrap();
        if *state != Work::Idle {
            return Err(
                "Başka bir indirme ya da çözümleme sürüyor. Önce o bitsin ya da durdur.".into(),
            );
        }
        *state = Work::Busy;
        Ok(Busy(self))
    }

    pub fn stop(&self) {
        let mut state = self.state.lock().unwrap();
        if *state == Work::Busy {
            *state = Work::Stopping;
        }
        drop(state);
        if let Some(child) = self.child.lock().unwrap().as_mut() {
            let _ = child.kill();
        }
    }

    fn stopping(&self) -> bool {
        *self.state.lock().unwrap() == Work::Stopping
    }

    /// Süreci başlatır ve bitene kadar bekler; `stop` araya girebilsin diye kilidi uzun tutmaz.
    /// `tick` hata döndürürse program kapatılır ve o hata sonuç olur.
    pub(crate) fn run(
        &self,
        command: &mut Command,
        mut tick: impl FnMut() -> Result<(), String>,
    ) -> Result<(), String> {
        if self.stopping() {
            return Err(STOPPED.into());
        }
        let child = command
            .spawn()
            .map_err(|error| format!("Program başlatılamadı: {error}"))?;
        *self.child.lock().unwrap() = Some(child);
        let mut code = None;
        let success = loop {
            let status = match self.child.lock().unwrap().as_mut() {
                Some(child) => child.try_wait(),
                None => break false,
            };
            match status {
                Ok(None) => {
                    if let Err(error) = tick() {
                        if let Some(mut child) = self.child.lock().unwrap().take() {
                            let _ = child.kill();
                            let _ = child.wait();
                        }
                        return Err(if self.stopping() {
                            STOPPED.into()
                        } else {
                            error
                        });
                    }
                    std::thread::sleep(Duration::from_millis(120));
                }
                Ok(Some(status)) => {
                    code = status.code();
                    break status.success();
                }
                Err(_) => break false,
            }
        };
        *self.child.lock().unwrap() = None;
        if self.stopping() {
            Err(STOPPED.into())
        } else if success {
            Ok(())
        } else {
            Err(format!("Program hata verdi ({})", code.unwrap_or(-1)))
        }
    }
}

impl Drop for Busy<'_> {
    fn drop(&mut self) {
        *self.0.state.lock().unwrap() = Work::Idle;
        *self.0.child.lock().unwrap() = None;
    }
}

pub(crate) fn hidden(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut command = Command::new(program);
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const NO_WINDOW: u32 = 0x0800_0000;
        const BELOW_NORMAL: u32 = 0x0000_4000;
        command.creation_flags(NO_WINDOW | BELOW_NORMAL);
    }
    command
}

/// Windows'un kendi araçları tam yoluyla çağrılır, PATH'teki aynı adlı program değil.
pub(crate) fn system(tool: &str) -> PathBuf {
    if cfg!(not(windows)) {
        return Path::new("/usr/bin").join(tool.trim_end_matches(".exe"));
    }
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
    Path::new(&root).join("System32").join(tool)
}

/// Bounce'la gelen bir programın dosya adı.
pub(crate) fn program_file(name: &str) -> String {
    format!("{name}{}", std::env::consts::EXE_SUFFIX)
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    crate::disk::models(app)
}

#[derive(Serialize)]
pub struct ModelStatus {
    pub file: &'static str,
    use_for: &'static str,
    megabytes: u32,
    ready: bool,
    /// Yarım kalmış indirmenin boyu; 0 ise başlamamış.
    part_mb: u64,
}

/// Ayarlar ekranı için bütün modeller ve diskteki durumları.
pub fn model_files(folder: &Path) -> Vec<ModelStatus> {
    let list: [(&Model, &str); 6] = [
        (&HARF, "Kelime zamanlayıcı"),
        (&SPLITTER, "Vokal ayırıcı (ekran kartı)"),
        (&LIGHT_SPLITTER, "Parça ayırıcı"),
        (&LARGE, "En doğru söz modeli"),
        (&TURBO, "Dengeli söz modeli"),
        (&SMALL, "Hızlı söz modeli"),
    ];
    list.into_iter()
        .map(|(model, use_for)| ModelStatus {
            file: model.file,
            use_for,
            megabytes: model.megabytes,
            ready: folder.join(model.file).is_file(),
            part_mb: part_size(folder, model) / 1_000_000,
        })
        .collect()
}

fn part_size(folder: &Path, model: &Model) -> u64 {
    let part = folder.join(format!("{}.part", model.file));
    part.metadata().map(|meta| meta.len()).unwrap_or(0)
}

/// Motorların bu bilgisayardaki gerçek denemesi: altı saniyelik bir ses ayrılıp dinlenir.
#[derive(Serialize)]
pub struct EngineCheck {
    /// Çalışmayan parçalar ve nedenleri; boşsa sorun yok.
    problems: Vec<String>,
    /// Vokali ayıran donanım ve süresi.
    device: Option<String>,
    split_seconds: f32,
    /// Denenen söz modeli ve süresi.
    ear: Option<&'static str>,
    ear_seconds: f32,
    /// Motorun son günlüğü; sorun bildirirken işe yarar.
    log: String,
}

#[tauri::command(async)]
pub fn engine_check(app: AppHandle, job: State<'_, Job>) -> Result<EngineCheck, String> {
    let _busy = job.begin()?;
    let models = folder(&app)?;
    let have = |model: &Model| models.join(model.file).is_file();
    let quality = QUALITIES.iter().find(|quality| have(quality.ear));
    let tools = Tools::open(&app, &job, quality.unwrap_or(&QUALITIES[0]))?;
    let mut check = EngineCheck {
        problems: Vec::new(),
        device: None,
        split_seconds: 0.0,
        ear: None,
        ear_seconds: 0.0,
        log: String::new(),
    };
    for program in ["whisper-cli", "stems-split", "harf"] {
        if !tools.engines.join(program_file(program)).is_file() {
            check.problems.push(format!(
                "{program} kurulumda yok. Virüs programı silmiş olabilir; Bounce’u yeniden kur."
            ));
        }
    }
    let rate = 44_100;
    let tone = |i: usize, hertz: f32| {
        let at = i as f32 / rate as f32;
        (at * hertz * std::f32::consts::TAU).sin() * 0.2 * (at * 5.0).sin().abs()
    };
    let song = Audio {
        rate,
        channels: 2,
        samples: (0..rate as usize * 6)
            .flat_map(|i| [tone(i, 220.0), tone(i, 331.0)])
            .collect(),
    };
    if check.problems.is_empty() && have(&SPLITTER) {
        progress(&app, "split", 0);
        fs::write(tools.desk.path("sarki.wav"), wav(&song, 24))
            .map_err(|error| error.to_string())?;
        let began = Instant::now();
        match tools.separate(&SPLITTER, true, "vocals", "split") {
            Ok(device) => {
                check.device = Some(device);
                check.split_seconds = began.elapsed().as_secs_f32();
            }
            Err(error) if error == STOPPED => return Err(error),
            Err(error) if error == NO_CARD => check.problems.push(
                "Ayırıcı ekran kartını göremedi, işlemciyle çalışacak (yavaş ama olur). Ekran kartı sürücünü güncellersen hızlanır.".into(),
            ),
            Err(error) => check.problems.push(format!(
                "Vokal ayırıcı ekran kartında çalışmadı, işlemciyle çalışacak. {error}"
            )),
        }
        check.log = tools.tail();
    }
    if let Some(quality) = quality.filter(|_| check.problems.len() < 2) {
        let began = Instant::now();
        let part = Region {
            start: 0.0,
            end: 6.0,
        };
        let heard = speech(&song);
        match tools.listen(&[Piece::new(&heard, part)], "tr", 0, 100) {
            Ok(_) => {
                check.ear = Some(quality.ear.file);
                check.ear_seconds = began.elapsed().as_secs_f32();
            }
            Err(error) if error == STOPPED => return Err(error),
            Err(error) => check.problems.push(error),
        }
        check.log.push_str(&tools.tail());
        if have(&HARF) {
            let table = tools.desk.path("deneme.harf");
            match tools.spell(&heard, "", &table) {
                Ok(_) => {}
                Err(error) if error == STOPPED => return Err(error),
                Err(_) => {
                    check
                        .problems
                        .push("Kelime zamanlayıcı çalışmadı; kelimelerin yeri kaba kalır.".into());
                    check.log.push_str(&tools.tail());
                }
            }
        }
    }
    Ok(check)
}

#[derive(Serialize)]
pub struct QualityStatus {
    id: &'static str,
    /// Bu kalite için daha inecek miktar; 0 ise hazır.
    missing_mb: u32,
    /// Eksik olsa da iş görür mü? (Yalnızca kelime zamanlayıcı eksikse evet.)
    works: bool,
}

#[tauri::command]
pub fn lyrics_status(app: AppHandle) -> Result<Vec<QualityStatus>, String> {
    let folder = folder(&app)?;
    let status = |id: &'static str| -> Result<QualityStatus, String> {
        let missing: Vec<&Model> = wanted(id)?
            .into_iter()
            .filter(|model| !folder.join(model.file).is_file())
            .collect();
        Ok(QualityStatus {
            id,
            missing_mb: missing.iter().map(|model| model.megabytes).sum(),
            works: missing.iter().all(|model| model.file == HARF.file),
        })
    };
    let ids = QUALITIES.iter().map(|quality| quality.id);
    ids.chain([STEMS, PARTS, TIMING]).map(status).collect()
}

#[derive(Serialize)]
pub struct Stems {
    vocal: PathBuf,
    rest: PathBuf,
    device: String,
}

/// Vokali ve altyapıyı iki ayrı WAV olarak seçilen klasöre yazar.
#[tauri::command(async)]
pub fn stems_export(
    app: AppHandle,
    job: State<'_, Job>,
    path: PathBuf,
    folder: PathBuf,
) -> Result<Stems, String> {
    let _busy = job.begin()?;
    let tools = Tools::open(&app, &job, &QUALITIES[0])?;
    if !tools.desk.models.join(SPLITTER.file).is_file() {
        return Err("Önce ayırma modelini indir".into());
    }
    let song = app.state::<Cache>().get(&path)?;
    let (vocal, device) = tools.split(&song)?;
    progress(&app, "write", 99);
    let (vocal, rest) = separate(&song, &vocal);
    Ok(Stems {
        vocal: save_part(&path, &folder, "vokal", &vocal)?,
        rest: save_part(&path, &folder, "altyapı", &rest)?,
        device,
    })
}

/// "Şarkı (davul).wav"; o adda dosya varsa üstüne yazmaz, numara verir.
fn save_part(song: &Path, folder: &Path, kind: &str, audio: &Audio) -> Result<PathBuf, String> {
    let stem = song.file_stem().unwrap_or_default().to_string_lossy();
    let target = (1..1000)
        .map(|n| match n {
            1 => folder.join(format!("{stem} ({kind}).wav")),
            _ => folder.join(format!("{stem} ({kind} {n}).wav")),
        })
        .find(|path| !path.exists())
        .ok_or("Bu adda çok fazla dosya var")?;
    fs::write(&target, wav(audio, 24)).map_err(|error| format!("Kaydedilemedi: {error}"))?;
    Ok(target)
}

#[derive(Serialize)]
pub struct Parts {
    vocal: PathBuf,
    drums: PathBuf,
    bass: PathBuf,
    melody: PathBuf,
    device: String,
}

/// Vokali, davulu, bası ve melodiyi dört ayrı WAV olarak seçilen klasöre yazar.
#[tauri::command(async)]
pub fn parts_export(
    app: AppHandle,
    job: State<'_, Job>,
    path: PathBuf,
    folder: PathBuf,
) -> Result<Parts, String> {
    let _busy = job.begin()?;
    let tools = Tools::open(&app, &job, &QUALITIES[0])?;
    let ready = |model: &&Model| tools.desk.models.join(model.file).is_file();
    if !wanted(PARTS)?.iter().all(ready) {
        return Err("Önce ayırma modelini indir".into());
    }
    let song = app.state::<Cache>().get(&path)?;
    let ([vocal, drums, bass, melody], device) = tools.parts(&song)?;
    progress(&app, "write", 99);
    Ok(Parts {
        vocal: save_part(&path, &folder, "vokal", &vocal)?,
        drums: save_part(&path, &folder, "davul", &drums)?,
        bass: save_part(&path, &folder, "bas", &bass)?,
        melody: save_part(&path, &folder, "melodi", &melody)?,
        device,
    })
}

fn progress(app: &AppHandle, step: &str, percent: u32) {
    let _ = app.emit_to("ui", "lyrics-progress", (step, percent.min(100)));
}

/// Yalnızca vokal ayırma; söz modeli gerekmez.
const STEMS: &str = "ayirma";
/// Dört parçaya ayırma; söz modeli gerekmez.
const PARTS: &str = "parcalar";
/// Eldeki sözün zamanlarını düzeltme; söz modeli gerekmez.
const TIMING: &str = "zaman";

fn wanted(id: &str) -> Result<Vec<&'static Model>, String> {
    Ok(match id {
        STEMS => vec![&SPLITTER],
        PARTS => vec![&SPLITTER, &LIGHT_SPLITTER],
        TIMING => vec![&SPLITTER, &HARF],
        _ => Quality::find(id)?.models(),
    })
}

/// Kalitenin (ya da vokal ayırmanın) eksik modellerini indirir.
#[tauri::command(async)]
pub fn lyrics_download(app: AppHandle, job: State<'_, Job>, id: String) -> Result<(), String> {
    let wanted = wanted(&id)?;
    let _busy = job.begin()?;
    let folder = folder(&app)?;
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let missing: Vec<&Model> = wanted
        .into_iter()
        .filter(|model| !folder.join(model.file).is_file())
        .collect();
    let total: u64 = missing.iter().map(|model| u64::from(model.megabytes)).sum();
    let have: u64 = missing.iter().map(|model| part_size(&folder, model)).sum();
    // Çalışırken şarkının açılmış hâli de buraya yazılır; onun payı da sayılır.
    crate::disk::need(&folder, total.saturating_sub(have / 1_000_000) + 300)?;
    let mut done = 0;
    for model in missing {
        download(&app, &job, &folder, model, done, total.max(1))?;
        done += u64::from(model.megabytes);
    }
    Ok(())
}

/// İndirme programının çıkış koduna göre ne yapılacağını söyler.
fn why(error: &str, folder: &Path) -> String {
    if let Err(full) = crate::disk::need(folder, 60) {
        return full;
    }
    let code = error.trim_end_matches(')').rsplit('(').next().unwrap_or("");
    match code {
        "23" => "Dosya yazılamadı. Disk dolu ya da klasör korumalı olabilir; Ayarlar > Depolama’dan başka yer seç.",
        "22" => "Model sunucusu şu an dosyayı vermedi. Birkaç dakika sonra tekrar dene, kaldığı yerden sürer.",
        "6" | "7" | "28" | "35" | "52" | "56" => "Bağlantı koptu. İnternetini kontrol edip tekrar başlat, kaldığı yerden sürer.",
        _ => "İndirme tamamlanmadı. Tekrar başlatırsan kaldığı yerden sürer.",
    }
    .into()
}

pub(crate) fn download(
    app: &AppHandle,
    job: &Job,
    folder: &Path,
    model: &Model,
    done: u64,
    total: u64,
) -> Result<(), String> {
    let target = folder.join(model.file);
    let part = folder.join(format!("{}.part", model.file));
    let mut last = u32::MAX;
    let mut address = model.source.to_string();
    if address.ends_with('/') {
        address.push_str(model.file);
    }
    // -C - : yarıda kalan indirme kaldığı yerden sürer.
    job.run(
        hidden(system("curl.exe"))
            .args([
                "-L",
                "--fail",
                "--silent",
                "--proto",
                "=https",
                "--retry",
                "3",
                "--ssl-revoke-best-effort",
                "-C",
                "-",
                "-o",
            ])
            .arg(&part)
            .arg(address),
        || {
            let size = part.metadata().map(|meta| meta.len()).unwrap_or(0) / 1_000_000;
            let percent = ((done + size) * 100 / total).min(99) as u32;
            if percent != last {
                last = percent;
                progress(app, "download", percent);
            }
            Ok(())
        },
    )
    .or_else(|error| {
        // Tamamı inmiş ama doğrulanmadan kapanmış dosyada sunucu "verecek bir şey yok" der.
        let full = u64::from(model.megabytes) * 985_000;
        match error.as_str() {
            STOPPED => Err(error),
            _ if part_size(folder, model) >= full => Ok(()),
            _ => Err(why(&error, folder)),
        }
    })?;
    progress(app, "check", 100);
    let mut command = if cfg!(windows) {
        hidden(system("certutil.exe"))
    } else {
        hidden(system("shasum"))
    };
    if cfg!(windows) {
        command.arg("-hashfile").arg(&part).arg("SHA256");
    } else {
        command.args(["-a", "256"]).arg(&part);
    }
    let output = command
        .stdout(Stdio::piped())
        .output()
        .map_err(|error| error.to_string())?;
    let text = String::from_utf8_lossy(&output.stdout).replace([' ', '\r'], "");
    // certutil özeti kendi satırında, shasum dosya adıyla aynı satırda yazar.
    let same = |line: &str| {
        let digest = if cfg!(windows) {
            line
        } else {
            line.get(..64).unwrap_or_default()
        };
        digest.eq_ignore_ascii_case(model.sha256)
    };
    if !text.lines().any(same) {
        let _ = fs::remove_file(&part);
        return Err("İnen dosya beklenenle aynı değil, silindi. Tekrar dene.".into());
    }
    fs::rename(part, target).map_err(|error| error.to_string())
}

#[derive(Serialize)]
pub struct Lyrics {
    language: String,
    lines: Vec<Vec<Word>>,
    /// Yapıştırılan sözün şarkıya uyumu, 0-1.
    fit: Option<f32>,
    /// Vokalin ayrıldığı donanım: ekran kartı mı, işlemci mi?
    device: String,
}

/// Motorların çalıştığı geçici klasör. Yollar göreli verilir; kullanıcı adındaki
/// Türkçe harfler motorları şaşırtmaz. İş bitince kendiliğinden silinir.
struct Desk {
    models: PathBuf,
    name: String,
}

impl Desk {
    fn open(models: PathBuf) -> Result<Self, String> {
        let name = format!("is-{}", std::process::id());
        fs::create_dir_all(models.join(&name)).map_err(|error| error.to_string())?;
        Ok(Self { models, name })
    }

    fn path(&self, file: &str) -> PathBuf {
        self.models.join(&self.name).join(file)
    }

    fn relative(&self, file: &str) -> OsString {
        format!("{}/{file}", self.name).into()
    }
}

impl Drop for Desk {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(self.models.join(&self.name));
    }
}

const RATE: u32 = 16_000;

fn speech(audio: &Audio) -> Audio {
    Audio {
        rate: RATE,
        channels: 1,
        samples: resample(&audio.mono(), audio.rate, RATE, 16),
    }
}

/// Şarkının tamamındaki sözler; zamanlar dosyanın kendi saniyesidir.
/// `text` verilirse yazım ondan alınır, motor yalnızca zamanları bulur.
#[tauri::command(async)]
pub fn lyrics_start(
    app: AppHandle,
    job: State<'_, Job>,
    path: PathBuf,
    quality: String,
    language: String,
    text: String,
) -> Result<Lyrics, String> {
    let quality = Quality::find(&quality)?;
    let models = folder(&app)?;
    // Zamanlayıcı yoksa da çıkar, yalnızca kelimelerin yeri kaba olur.
    let ready = |model: &&Model| model.file == HARF.file || models.join(model.file).is_file();
    if !quality.models().iter().all(ready) {
        return Err("Önce söz modelini indir".into());
    }
    if !language.chars().all(|letter| letter.is_ascii_alphabetic()) {
        return Err("Dil geçersiz".into());
    }
    let _busy = job.begin()?;
    let tools = Tools::open(&app, &job, quality)?;

    let song = app.state::<Cache>().get(&path)?;
    let (vocal, device) = if quality.split {
        tools.vocal(&path, &song)?
    } else {
        (speech(&song), "işlemci".to_string())
    };
    let parts = pieces(&vocal);
    if parts.is_empty() {
        return Ok(Lyrics {
            language,
            lines: Vec::new(),
            fit: None,
            device,
        });
    }

    let began = Instant::now();
    let whole: Vec<Piece> = parts.iter().map(|&part| Piece::new(&vocal, part)).collect();
    let first = if quality.split { 40 } else { 90 };
    let mut heard = tools.listen(&whole, &language, 0, first)?;
    // Dil kendiliğinden bulunuyorsa her parça ayrı karar verir; azınlık çoğunluğa uyar.
    let common = common_language(&heard);
    let odd: Vec<usize> = (0..parts.len())
        .filter(|&i| heard[i].language != common)
        .collect();
    if !odd.is_empty() {
        let again: Vec<Piece> = odd.iter().map(|&i| whole[i]).collect();
        let found = tools.listen(&again, &common, first, first + 5)?;
        for (i, found) in odd.into_iter().zip(found) {
            heard[i] = found;
        }
    }
    let mut takes: Vec<Vec<Vec<Word>>> = heard.into_iter().map(|one| vec![one.words]).collect();
    if quality.split {
        // Tek dinleyiş şarkıda sık yanılır. Aynı parça bir de beatle birlikte, bir de ağır ve pes
        // dinlenir; her seferinde başka yerde yanıldığı için doğrusu ortaya çıkar. Yavaş
        // bilgisayarda (ekran kartı yoksa) yalnızca emin olunmayan parçalar için.
        let sung: f64 = parts.iter().map(|part| part.end - part.start).sum();
        let slow = began.elapsed().as_secs_f64() > 25.0 + sung;
        let chosen: Vec<usize> = (0..parts.len())
            .filter(|&i| !slow || sureness(&takes[i][0]) < 0.62)
            .collect();
        let mix = speech(&song);
        let calm = chosen.iter().map(|&i| Piece::calm(&vocal, parts[i]));
        let more: Vec<Piece> = chosen
            .iter()
            .map(|&i| Piece::new(&mix, parts[i]))
            .chain(calm)
            .collect();
        if !more.is_empty() {
            let found = tools.listen(&more, &common, first + 5, 95)?;
            for (&i, found) in chosen.iter().chain(&chosen).zip(found) {
                takes[i].push(found.words);
            }
        }
    }
    drop(song);
    progress(&app, "place", 95);

    let turkish = matches!(common.as_str(), "tr" | "az");
    let letters = if quality.split {
        let spoken = takes.iter().flatten().flatten().map(|word| &*word.text);
        let all: String = spoken.chain([text.as_str()]).collect();
        tools.letters(&path, &vocal, &all)?
    } else {
        None
    };
    // Her dinleyiş önce sese oturur: aynı kelimenin yeri hepsinde aynı olunca karşılaştırılabilir.
    let mut words: Vec<Word> = takes
        .into_iter()
        .flat_map(|mut takes| {
            if let Some(letters) = &letters {
                for take in &mut takes {
                    align(letters, take, REACH, turkish);
                }
            }
            vote(takes)
        })
        .collect();
    if let Some(letters) = &letters {
        align(letters, &mut words, REACH, turkish);
        audible(&mut words, &vocal);
    } else if quality.split {
        // Beat ayrılmadıysa davullar kelime başı sanılır; o zaman motorun zamanı kalır.
        settle(&mut words, &vocal);
    }
    // Nakarat çoğu şarkıda kopyala yapıştırdır: aynı ses kaç kez geçiyorsa o kadar kez
    // dinlenmiş olur, en emin duyulan hepsine yazılır.
    if quality.split && text.trim().is_empty() {
        unite(&mut words, &twins(&vocal.mono(), vocal.rate));
    }
    let (mut lines, mut fit) = if text.trim().is_empty() {
        let mut lines = rows(words);
        agree(&mut lines);
        (lines, None)
    } else {
        let (lines, fit) = place(&words, &text, sung(&vocal));
        (lines, Some(fit))
    };
    // Koro gibi motorun çözemediği yerde eldeki söz yine de işe yarasın.
    let lost = fit.is_some_and(|fit| fit < 0.15);
    if lost {
        lines = lay(&text, &vocal);
        fit = Some(0.0);
    }
    if let Some(letters) = &letters {
        // Kullanıcının yazdığı söz tamdır ama motorun duymadığı kelime kabaca dağıtılmıştır;
        // aranacak pay geniş olur. Duyulan sözde eksik kelime olabilir, pay dar kalır.
        let reach = match fit {
            _ if lost => 8.0,
            Some(_) => 5.0,
            None => REACH,
        };
        fasten(&mut lines, letters, &vocal, reach, turkish);
    }
    Ok(Lyrics {
        language: common,
        lines,
        fit,
        device,
    })
}

/// Motorun söylediği zaman bu kadar kayabilir (ölçülen en kötüsü 1,3 sn).
const REACH: f64 = 2.0;

/// Satırları harflerin duyulduğu yere oturtur; satırların bölünüşü değişmez.
fn fasten(
    lines: &mut [Vec<Word>],
    letters: &Letters,
    vocal: &Audio,
    reach: f64,
    turkish: bool,
) -> bool {
    let mut words: Vec<Word> = lines.iter().flatten().cloned().collect();
    if !align(letters, &mut words, reach, turkish) {
        return false;
    }
    hold(&mut words, vocal);
    for (old, new) in lines.iter_mut().flatten().zip(words) {
        *old = new;
    }
    true
}

/// Eldeki sözü (elle yazılmış, düzeltilmiş ya da boşlukla basılmış) vokale oturtur. Yazıya
/// dokunulmaz. `quick`: yalnızca bu şarkı daha önce dinlendiyse, beklemeden; değilse `None`.
#[tauri::command(async)]
pub fn lyrics_align(
    app: AppHandle,
    job: State<'_, Job>,
    path: PathBuf,
    lines: Vec<Vec<Word>>,
    language: String,
    reach: f64,
    quick: bool,
) -> Result<Option<Vec<Vec<Word>>>, String> {
    let mut lines = lines;
    let sane = |word: &Word| word.start.is_finite() && word.end.is_finite();
    if !reach.is_finite() || !lines.iter().flatten().all(sane) {
        return Err("Söz zamanları geçersiz".into());
    }
    let models = folder(&app)?;
    let text: String = lines.iter().flatten().map(|word| &*word.text).collect();
    let kept = kept(&models, &path);
    let found = heard_before(&kept, &text).and_then(|one| Some((decode(&kept).ok()?, one)));
    let (vocal, letters) = match found {
        Some(both) => both,
        None if quick => return Ok(None),
        None => {
            if !models.join(HARF.file).is_file() {
                return Err("Önce kelime zamanlayıcıyı indir".into());
            }
            let _busy = job.begin()?;
            let tools = Tools::open(&app, &job, &QUALITIES[0])?;
            let song = app.state::<Cache>().get(&path)?;
            let (vocal, _) = tools.vocal(&path, &song)?;
            drop(song);
            let letters = tools.letters(&path, &vocal, &text)?;
            (vocal, letters.ok_or("Kelime zamanlayıcı çalışmadı")?)
        }
    };
    let turkish = matches!(language.as_str(), "tr" | "az" | "auto" | "");
    let done = fasten(
        &mut lines,
        &letters,
        &vocal,
        reach.clamp(0.05, 30.0),
        turkish,
    );
    Ok(done.then_some(lines))
}

/// Ayrılmış vokalin saklandığı dosya. Şarkı değişirse adı da değişir; harf çizelgesi yanındadır.
fn kept(models: &Path, path: &Path) -> PathBuf {
    let stamp = path
        .metadata()
        .and_then(|meta| Ok((meta.len(), meta.modified()?)))
        .map(|(size, time)| format!("{size}-{time:?}"))
        .unwrap_or_default();
    let hash = format!("{}|{stamp}", path.display())
        .bytes()
        .fold(0xcbf2_9ce4_8422_2325u64, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
        });
    models.join("vokaller").join(format!("{hash:016x}.wav"))
}

/// Bu şarkının harf çizelgesi hazır mı ve sözdeki bütün harfleri tanıyor mu?
fn heard_before(kept: &Path, text: &str) -> Option<Letters> {
    let letters = Letters::read(&fs::read(kept.with_extension("harf")).ok()?)?;
    letters.covers(&known(text)).then_some(letters)
}

/// Modelin tanıdığı harfler ve numaraları.
fn alphabet() -> &'static HashMap<char, u32> {
    static LETTERS: std::sync::OnceLock<HashMap<char, u32>> = std::sync::OnceLock::new();
    LETTERS.get_or_init(|| {
        ALPHABET
            .lines()
            .filter_map(|line| {
                let (letter, number) = line.split_once(' ')?;
                Some((char::from_u32(letter.parse().ok()?)?, number.parse().ok()?))
            })
            .collect()
    })
}

/// Yazının modelce tanınan kısmı; tanınmayan işaret için şarkı yeniden dinlenmez.
fn known(text: &str) -> String {
    let small = text.chars().flat_map(char::to_lowercase);
    small
        .filter(|letter| alphabet().contains_key(letter))
        .collect()
}

struct Heard {
    language: String,
    words: Vec<Word>,
}

fn sureness(words: &[Word]) -> f32 {
    words.iter().map(|word| word.sure).sum::<f32>() / words.len().max(1) as f32
}

/// Motora verilen bir parça.
#[derive(Clone, Copy)]
struct Piece<'a> {
    audio: &'a Audio,
    part: Region,
    /// 1'den küçükse o oranda ağır ve pes dinletilir.
    speed: f64,
}

impl<'a> Piece<'a> {
    fn new(audio: &'a Audio, part: Region) -> Self {
        Self {
            audio,
            part,
            speed: 1.0,
        }
    }

    /// Ağırlaştırılmış; motorun 30 saniyelik penceresine sığacak kadar.
    fn calm(audio: &'a Audio, part: Region) -> Self {
        Self {
            speed: ((part.end - part.start) / 29.5).clamp(0.88, 1.0),
            ..Self::new(audio, part)
        }
    }

    fn cut(&self) -> Audio {
        let rate = f64::from(self.audio.rate);
        let at = |seconds: f64| ((seconds * rate) as usize).min(self.audio.samples.len());
        let samples = &self.audio.samples[at(self.part.start)..at(self.part.end)];
        Audio {
            rate: self.audio.rate,
            channels: 1,
            samples: resample(
                samples,
                (rate * self.speed).round() as u32,
                self.audio.rate,
                16,
            ),
        }
    }
}

fn common_language(heard: &[Heard]) -> String {
    let mut votes: HashMap<&str, usize> = HashMap::new();
    for piece in heard {
        *votes.entry(&piece.language).or_default() += piece.words.len();
    }
    votes
        .into_iter()
        .max_by_key(|&(_, count)| count)
        .map_or("tr", |(language, _)| language)
        .to_string()
}

struct Tools<'a> {
    app: &'a AppHandle,
    job: &'a Job,
    engines: PathBuf,
    desk: Desk,
    quality: &'static Quality,
}

impl<'a> Tools<'a> {
    fn open(app: &'a AppHandle, job: &'a Job, quality: &'static Quality) -> Result<Self, String> {
        Ok(Self {
            app,
            job,
            engines: app
                .path()
                .resource_dir()
                .map_err(|error| error.to_string())?
                .join("motor"),
            desk: Desk::open(folder(app)?)?,
            quality,
        })
    }

    /// Motoru çalıştırır, hata çıktısını satır satır `notice`e verir.
    fn engine(
        &self,
        program: &str,
        arguments: &[OsString],
        mut notice: impl FnMut(&str) -> Result<(), String>,
    ) -> Result<(), String> {
        let log = self.desk.path("gunluk.txt");
        let file = fs::File::create(&log).map_err(|error| error.to_string())?;
        let mut seen = 0;
        let mut read = || -> Result<(), String> {
            let mut text = String::new();
            if let Ok(mut file) = fs::File::open(&log) {
                let _ = std::io::Seek::seek(&mut file, std::io::SeekFrom::Start(seen));
                let mut bytes = Vec::new();
                seen += file.read_to_end(&mut bytes).unwrap_or(0) as u64;
                text = String::from_utf8_lossy(&bytes).into_owned();
            }
            text.split(['\n', '\r']).try_for_each(&mut notice)
        };
        let result = self.job.run(
            hidden(self.engines.join(program_file(program)))
                .current_dir(&self.desk.models)
                .args(arguments)
                .stderr(file),
            &mut read,
        );
        let _ = read();
        if result
            .as_ref()
            .is_err_and(|error| error != STOPPED && error != NO_CARD)
        {
            // Sorun bildirilirse bakılabilsin diye son günlük durur.
            let _ = fs::copy(&log, self.desk.models.join("soz-hatasi.txt"));
        }
        result
    }

    /// Motorun son yazdıklarının sonu.
    fn tail(&self) -> String {
        let log = fs::read(self.desk.path("gunluk.txt")).unwrap_or_default();
        String::from_utf8_lossy(&log[log.len().saturating_sub(1200)..]).into_owned()
    }

    /// Ayrılmış vokal, 16 kHz tek kanal. Aynı dosya için bir kez yapılır.
    fn vocal(&self, path: &Path, song: &Audio) -> Result<(Audio, String), String> {
        let kept = kept(&self.desk.models, path);
        if let Ok(audio) = decode(&kept) {
            return Ok((audio, "hazırdı".into()));
        }
        let (vocal, device) = self.split(song)?;
        let vocal = speech(&vocal);
        if let Some(folder) = kept.parent() {
            let _ = fs::create_dir_all(folder);
            prune(folder);
        }
        let _ = fs::write(&kept, wav(&vocal, 16));
        Ok((vocal, device))
    }

    /// Vokali beatten ayırır; ayırıcının kendi hızında, bütün kanallarıyla. Ekran kartı
    /// yoksa ya da yetmezse işlemcide de makul sürede biten hafif modele geçer.
    fn split(&self, song: &Audio) -> Result<(Audio, String), String> {
        progress(self.app, "split", 0);
        let input = self.desk.path("sarki.wav");
        fs::write(&input, wav(song, 24)).map_err(|error| error.to_string())?;
        let device = match self.separate(&SPLITTER, true, "vocals", "split") {
            Err(error) if error != STOPPED => {
                if !self.desk.models.join(LIGHT_SPLITTER.file).is_file() {
                    let total = u64::from(LIGHT_SPLITTER.megabytes);
                    download(
                        self.app,
                        self.job,
                        &self.desk.models,
                        &LIGHT_SPLITTER,
                        0,
                        total,
                    )?;
                }
                self.separate(&LIGHT_SPLITTER, false, "vocals", "split-cpu")
            }
            done => done,
        }
        .map_err(|error| match error.as_str() {
            STOPPED => error,
            _ => "Vokal ayrılamadı. Sözler için “Hızlı” kaliteyi deneyebilirsin.".into(),
        })?;
        Ok((decode(&self.desk.path("vocals.wav"))?, device))
    }

    /// Vokal, davul, bas ve melodi. Ekran kartı varsa vokali büyük model alır, kalanı hafif
    /// model böler; böylece davula ve melodiye vokal sızmaz. Yoksa hepsini hafif model ayırır.
    fn parts(&self, song: &Audio) -> Result<([Audio; 4], String), String> {
        let fail = |error: String| match error.as_str() {
            STOPPED => error,
            _ => "Şarkı parçalara ayrılamadı. Başka programları kapatıp tekrar dene.".into(),
        };
        let input = self.desk.path("sarki.wav");
        let hand = |audio: &Audio| fs::write(&input, wav(audio, 24)).map_err(|e| e.to_string());
        let part = |name: &str| decode(&self.desk.path(&format!("{name}.wav")));
        hand(song)?;
        match self.separate(&SPLITTER, true, "vocals", "split") {
            Ok(device) => {
                let (vocal, rest) = separate(song, &part("vocals")?);
                hand(&rest)?;
                match self.separate(&LIGHT_SPLITTER, true, "drums,bass", "split-parts") {
                    Err(error) if error != STOPPED => {
                        self.separate(&LIGHT_SPLITTER, false, "drums,bass", "split-cpu")
                    }
                    done => done,
                }
                .map_err(fail)?;
                let parts = four(song, &vocal, &part("drums")?, &part("bass")?);
                Ok((parts, device))
            }
            Err(error) if error == STOPPED => Err(error),
            Err(_) => {
                let device = self
                    .separate(&LIGHT_SPLITTER, false, "vocals,drums,bass", "split-cpu")
                    .map_err(fail)?;
                let parts = four(song, &part("vocals")?, &part("drums")?, &part("bass")?);
                Ok((parts, device))
            }
        }
    }

    /// `stems`: istenen sesler, virgülle. Kullanılan donanımın adını döndürür.
    fn separate(
        &self,
        model: &Model,
        card: bool,
        stems: &str,
        step: &str,
    ) -> Result<String, String> {
        progress(self.app, step, 0);
        let mut arguments: Vec<OsString> = vec![
            "--model".into(),
            model.file.into(),
            "--input".into(),
            self.desk.relative("sarki.wav"),
            "--out".into(),
            OsString::from(&self.desk.name),
            "--stems".into(),
            stems.into(),
            // 16 bit yazarken yüksek sesi kısar; o zaman şarkıdan çıkarınca iz kalır.
            "--float32".into(),
        ];
        if !card {
            arguments.extend(["--device".into(), "cpu".into()]);
        }
        let mut device = String::from("işlemci");
        self.engine("stems-split", &arguments, |line| {
            if let Some((_, rest)) = line.split_once(") on ") {
                let name = rest.split(':').next().unwrap_or(rest);
                if !name.to_lowercase().contains("cpu") {
                    device = name.to_string();
                } else if card {
                    return Err(NO_CARD.into());
                }
            }
            let part = line.split_once("segment ").and_then(|(_, rest)| {
                let (done, total) = rest.split_once('/')?;
                Some((
                    done.trim().parse::<u32>().ok()?,
                    total.trim().parse::<u32>().ok()?,
                ))
            });
            if let Some((done, total)) = part {
                progress(self.app, step, done * 100 / total.max(1));
            }
            Ok(())
        })?;
        Ok(device)
    }

    /// Şarkının harf çizelgesi. Bir kez çıkarılır, vokalin yanında durur. Zamanlayıcı yoksa
    /// ya da çalışmazsa `None`: sözler yine çıkar, yerleri kaba kalır.
    fn letters(&self, path: &Path, vocal: &Audio, text: &str) -> Result<Option<Letters>, String> {
        let kept = kept(&self.desk.models, path);
        if let Some(letters) = heard_before(&kept, text) {
            return Ok(Some(letters));
        }
        if !self.desk.models.join(HARF.file).is_file() {
            return Ok(None);
        }
        let fresh = self.desk.path("harf");
        match self.spell(vocal, text, &fresh) {
            Err(error) if error == STOPPED => return Err(error),
            Err(_) => return Ok(None),
            Ok(()) => {}
        }
        let bytes = fs::read(&fresh).unwrap_or_default();
        let _ = fs::write(kept.with_extension("harf"), &bytes);
        Ok(Letters::read(&bytes))
    }

    /// Harf kulağını çalıştırır; Latin ve Kiril harflerinin yanında sözde geçenler de aranır.
    fn spell(&self, vocal: &Audio, text: &str, target: &Path) -> Result<(), String> {
        progress(self.app, "align", 0);
        let text = known(text);
        let mut list = String::from("0 0\n");
        let mut wanted: Vec<(&char, &u32)> = alphabet()
            .iter()
            .filter(|(&letter, _)| {
                matches!(letter, ' ' | '\'' | 'a'..='z' | 'ß'..='ž' | 'а'..='џ')
                    || text.contains(letter)
            })
            .collect();
        wanted.sort();
        for (letter, number) in wanted {
            list.push_str(&format!("{} {number}\n", *letter as u32));
        }
        fs::write(self.desk.path("harfler.txt"), list).map_err(|error| error.to_string())?;
        fs::write(self.desk.path("vokal16.wav"), wav(vocal, 16))
            .map_err(|error| error.to_string())?;
        let name = target.file_name().unwrap_or_default().to_string_lossy();
        let arguments = [
            HARF.file.into(),
            self.desk.relative("harfler.txt"),
            self.desk.relative("vokal16.wav"),
            self.desk.relative(&name),
        ];
        self.engine("harf", &arguments, |line| {
            if let Some(percent) = percent(line) {
                progress(self.app, "align", percent);
            }
            Ok(())
        })
    }

    /// Parçaları tek seferde dinletir; model bir kez yüklenir.
    fn listen(
        &self,
        parts: &[Piece],
        language: &str,
        from: u32,
        to: u32,
    ) -> Result<Vec<Heard>, String> {
        progress(self.app, "listen", from);
        // Bilgisayar kullanılabilir kalsın diye çekirdeklerin yarısından biraz fazlası.
        let threads = std::thread::available_parallelism().map_or(4, |count| count.get());
        let mut arguments: Vec<OsString> = [
            "-m",
            self.quality.ear.file,
            "-l",
            language,
            // Beş ayrı ihtimal birlikte izlenir; şarkıda en çok bu fark ettirir.
            "-bs",
            "5",
            "-bo",
            "5",
            // Önceki parçanın yazısı taşınmaz: bir hata bütün şarkıya yayılmaz.
            "-mc",
            "0",
            "-sns",
            "-nfa",
            "-dtw",
            self.quality.timing,
            "-ojf",
            "-pp",
            "-t",
        ]
        .into_iter()
        .map(OsString::from)
        .collect();
        arguments.push(
            (threads * 5 / 8)
                .clamp(threads.min(4), 12)
                .to_string()
                .into(),
        );
        for (i, piece) in parts.iter().enumerate() {
            fs::write(self.desk.path(&format!("p{i}.wav")), wav(&piece.cut(), 16))
                .map_err(|error| error.to_string())?;
            let _ = fs::remove_file(self.desk.path(&format!("p{i}.json")));
            arguments.extend([
                "-f".into(),
                self.desk.relative(&format!("p{i}.wav")),
                "-of".into(),
                self.desk.relative(&format!("p{i}")),
            ]);
        }
        let count = parts.len() as u32;
        let ready = || {
            (0..count)
                .filter(|i| self.desk.path(&format!("p{i}.json")).is_file())
                .count() as u32
        };
        let hear = |arguments: &[OsString]| {
            self.engine("whisper-cli", arguments, |line| {
                if let Some(inside) = percent(line) {
                    let done = ready() * 100 + inside.min(99);
                    let share = (done / count.max(1)).min(100);
                    progress(self.app, "listen", from + (to - from) * share / 100);
                }
                Ok(())
            })
        };
        // Ekran kartında olmazsa (bellek yetmez, sürücü eski) aynı iş işlemciyle yapılır.
        match hear(&arguments) {
            Err(error) if error != STOPPED => {
                arguments.push("-ng".into());
                hear(&arguments)
            }
            done => done,
        }
        .map_err(|error| match error.as_str() {
            STOPPED => error,
            _ => "Sözler çıkarılamadı. Daha küçük bir kaliteyi deneyebilirsin.".into(),
        })?;
        parts
            .iter()
            .enumerate()
            .map(|(i, piece)| {
                let json = fs::read(self.desk.path(&format!("p{i}.json")))
                    .map_err(|_| "Söz motoru sonuç üretmedi".to_string())?;
                read(&json, piece.part, piece.speed)
            })
            .collect()
    }
}

/// "progress = 40%" satırındaki sayı.
fn percent(line: &str) -> Option<u32> {
    let (_, rest) = line.split_once("progress =")?;
    rest.trim().trim_end_matches('%').parse().ok()
}

/// En yeni on şarkının vokali ve harf çizelgesi durur; bir dakikası 3 MB kadar.
fn prune(folder: &Path) {
    let mut files: Vec<_> = fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| Some((entry.metadata().ok()?.modified().ok()?, entry.path())))
        .collect();
    files.sort();
    for (_, path) in files.iter().rev().skip(20) {
        let _ = fs::remove_file(path);
    }
}

#[derive(Deserialize)]
struct Output {
    result: OutputLanguage,
    transcription: Vec<OutputSegment>,
}

#[derive(Deserialize)]
struct OutputLanguage {
    language: String,
}

#[derive(Deserialize)]
struct OutputSegment {
    #[serde(default)]
    tokens: Vec<OutputToken>,
}

#[derive(Deserialize)]
struct OutputToken {
    text: String,
    offsets: Option<Offsets>,
    p: f32,
    /// Dikkat haritasından okunan zaman, saniyenin yüzde biri; yoksa -1.
    #[serde(default = "missing")]
    t_dtw_start: i64,
    #[serde(default = "missing")]
    t_dtw: i64,
}

fn missing() -> i64 {
    -1
}

#[derive(Deserialize)]
struct Offsets {
    from: i64,
    to: i64,
}

/// Hece harfin ortasından bölünebilir: "ğ"nin iki baytı iki ayrı parçada gelir.
/// Bu yüzden baytlar tek tek okunur, harf tamamlanınca yazıya çevrilir.
fn read(json: &[u8], part: Region, speed: f64) -> Result<Heard, String> {
    let raw: String = json.iter().map(|&byte| char::from(byte)).collect();
    let output: Output =
        serde_json::from_str(&raw).map_err(|error| format!("Sözler okunamadı: {error}"))?;
    let length = part.end - part.start;
    let mut tokens: Vec<Token> = Vec::new();
    let mut half: Option<(Vec<u8>, Token)> = None;
    for token in output
        .transcription
        .into_iter()
        .flat_map(|segment| segment.tokens)
    {
        let rough = token
            .offsets
            .map_or((0.0, 0.0), |at| (at.from as f64 / 1e3, at.to as f64 / 1e3));
        let fine = (token.t_dtw_start as f64 / 100.0, token.t_dtw as f64 / 100.0);
        let (from, to) = if token.t_dtw_start >= 0 && token.t_dtw >= token.t_dtw_start {
            fine
        } else {
            rough
        };
        let mut bytes: Vec<u8> = token.text.chars().map(|letter| letter as u8).collect();
        let mut made = Token {
            text: String::new(),
            // Ağır dinletilen parçanın saati şarkınınkine çevrilir.
            start: (from * speed).clamp(0.0, length),
            end: (to * speed).clamp(0.0, length),
            sure: token.p,
        };
        if let Some((before, first)) = half.take() {
            bytes = [before, bytes].concat();
            made.start = first.start;
            made.sure = made.sure.min(first.sure);
        }
        match std::str::from_utf8(&bytes) {
            // Hata uzunluğu yoksa yazı bozuk değil, yarımdır.
            Err(error) if error.error_len().is_none() => half = Some((bytes, made)),
            _ => {
                made.text = String::from_utf8_lossy(&bytes).into_owned();
                tokens.push(made);
            }
        }
    }
    let mut words = join(&tokens, part.start);
    scrub(&mut words);
    // Motor çözemediği yere altyazı imzası yazar; duymamış sayılır, parça yeniden dinlenir.
    if invented(&words) {
        words.clear();
    }
    Ok(Heard {
        language: output.result.language,
        words,
    })
}

#[tauri::command]
pub fn lyrics_cancel(job: State<'_, Job>) {
    job.stop();
}
