"""Kurulu Bounce'u gerçek Windows masaüstünde dener ve ölçer.

Kullanım: python scripts/e2e.py <Bounce.exe> <çıktı klasörü>
Tuşlara gerçekten basar, pencereyi gerçekten kapatır. Sayfanın içini WebView2'nin
hata ayıklama kapısından okur; bu kapı yalnızca bu betik açtığında vardır.

Site sekmeleri sıradan bir sayfayla denenir; yalnızca scam uzantısı ve skin için SoundCloud'un
ana sayfası bir kez açılır, giriş yapılmaz.
"""

import array
import base64
import http.server
import ctypes
import io
import itertools
import json
import os
import math
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import wave
from ctypes import wintypes
from pathlib import Path

import psutil
import soundfile
import websocket
from PIL import ImageGrab

from fake_sites import Sites

EXE, OUT = Path(sys.argv[1]).resolve(), Path(sys.argv[2])
TEST_PAGE = "https://example.com/"
DATA = Path(os.environ["APPDATA"]) / "io.github.kuzuw.bounce"
MUSIC = Path(tempfile.mkdtemp(prefix="bounce-sarkilar-"))
SAMPLES = "https://raw.githubusercontent.com/ggml-org/whisper.cpp/v1.9.6/samples/"
OUT.mkdir(parents=True, exist_ok=True)
PORT = 9222
ENV = os.environ | {
    # Sınama yazıları Türkçe arar; makinenin dili İngilizce.
    "BOUNCE_DIL": "tr",
    # Sınama bilgisayarında kamera yok; tarayıcının kendi deneme görüntüsü kullanılır.
    "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": f"--remote-debugging-port={PORT} --use-fake-device-for-media-stream --use-fake-ui-for-media-stream"
}

user32 = ctypes.windll.user32
user32.SetProcessDPIAware()
VK = {"ctrl": 0x11, "alt": 0x12, "B": 0x42, "T": 0x54, "W": 0x57, "M": 0x4D, "N": 0x4E, "F": 0x46, "play": 0xB3, "next": 0xB0}
WM_CLOSE, GWL_EXSTYLE, WS_EX_TOPMOST, KEYUP = 0x10, -20, 0x8, 0x2

checks, metrics = [], {}


def check(name, ok, detail="", required=True):
    checks.append(
        {"name": name, "ok": bool(ok), "detail": str(detail), "required": required}
    )
    print(("GEÇTİ " if ok else "KALDI ") + name, detail, flush=True)


def wait(condition, timeout=10.0, step=0.005):
    end = time.perf_counter() + timeout
    while time.perf_counter() < end:
        value = condition()
        if value:
            return value
        time.sleep(step)
    return None


def press(*keys):
    for key in keys:
        user32.keybd_event(VK[key], 0, 0, 0)
    for key in reversed(keys):
        user32.keybd_event(VK[key], 0, KEYUP, 0)


def main_window(pid):
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def visit(hwnd, _):
        owner = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid:
            title = ctypes.create_unicode_buffer(256)
            user32.GetWindowTextW(hwnd, title, 256)
            if title.value == "Bounce":
                found.append(hwnd)
        return True

    user32.EnumWindows(visit, 0)
    return found[0] if found else None


def visible(pid):
    hwnd = main_window(pid)
    return hwnd if hwnd and user32.IsWindowVisible(hwnd) else None


def rect(hwnd):
    r = wintypes.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(r))
    return [r.left, r.top, r.right, r.bottom]


def launch(*args, **extra):
    started = time.perf_counter()
    return subprocess.Popen([str(EXE), *args], env=ENV | extra), started


def tree(pid):
    root = psutil.Process(pid)
    return [root, *root.children(recursive=True)]


def stop(app):
    for process in reversed(tree(app.pid)):
        try:
            process.kill()
        except psutil.Error:
            pass
    app.wait()
    time.sleep(1.5)


def usage(pid, seconds=10):
    """Uygulama ve WebView2 süreçlerinin toplam özel belleği (MB) ve CPU'su (%)."""
    # Dış bağlantı testinin açtığı tarayıcı da alt süreç görünür, o sayılmaz.
    own = {EXE.name.lower(), "msedgewebview2.exe"}
    processes = [process for process in tree(pid) if process.name().lower() in own]

    def cpu():
        total = 0.0
        for process in processes:
            try:
                times = process.cpu_times()
                total += times.user + times.system
            except psutil.Error:
                pass
        return total

    before, started = cpu(), time.perf_counter()
    time.sleep(seconds)
    percent = 100 * (cpu() - before) / (time.perf_counter() - started)
    private = working = 0
    for process in processes:
        try:
            info = process.memory_full_info()
            private += info.uss
            working += info.rss
        except psutil.Error:
            pass
    return {
        "ozel_mb": round(private / 2**20),
        "calisma_mb": round(working / 2**20),
        "cpu_yuzde": round(percent, 2),
        "surec": len(processes),
    }


def grab(name):
    try:
        ImageGrab.grab().save(OUT / name)
    except OSError as error:
        print("Ekran görüntüsü alınamadı:", error)


def stuck(method, params):
    """Donma anında süreçlerin işlemci ve bellek kullanımı."""
    family = [one for one in psutil.process_iter(["name", "cmdline"]) if (one.info["name"] or "").lower() in (EXE.name.lower(), "msedgewebview2.exe", "msmpeng.exe")]
    before = {}
    for one in family:
        try:
            before[one.pid] = [sum(one.cpu_times()[:2]), {t.id: t.user_time + t.system_time for t in one.threads()}]
        except psutil.Error:
            pass
    time.sleep(3)
    lines = [f"{method} {json.dumps(params)[:160]}", f"bellek {psutil.virtual_memory()}", f"işlemci {psutil.cpu_percent(1, percpu=True)}"]
    for one in family:
        try:
            line = " ".join(one.info["cmdline"] or [])
            kind = next((part for part in line.split() if part.startswith(("--type=", "--utility-sub"))), "ana")
            used = sum(one.cpu_times()[:2]) - before[one.pid][0]
            busy = sorted(((round(t.user_time + t.system_time - before[one.pid][1].get(t.id, 0), 2), t.id) for t in one.threads()), reverse=True)[:4]
            lines.append(f"{one.pid} {one.info['name']} {kind} {used:.1f} sn/3 {one.memory_info().rss >> 20} MB iş parçacıkları {busy}")
        except (psutil.Error, KeyError):
            pass
    try:
        lines.append(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=5).read().decode()[:3000])
    except OSError as error:
        lines.append(repr(error))
    with (OUT / "donma.txt").open("a", encoding="utf-8") as file:
        file.write("\n".join(lines) + "\n\n")
    grab(f"donma-{len(checks)}.png")


class Page:
    """WebView2'deki bir sayfa, Chrome DevTools Protocol üzerinden."""

    def __init__(self, target):
        self.ws = websocket.create_connection(
            target["webSocketDebuggerUrl"], timeout=30, suppress_origin=True
        )
        self.ids = itertools.count(1)

    def send(self, method, **params):
        number = next(self.ids)
        self.ws.send(json.dumps({"id": number, "method": method, "params": params}))
        began, warned = time.time(), False
        while True:
            try:
                reply = json.loads(self.ws.recv())
            except websocket.WebSocketTimeoutException:
                # Sayfa 30 saniyedir cevap vermiyor: o an neyin çalıştığı yazılır, biraz daha beklenir.
                if not warned:
                    stuck(method, params)
                    warned = True
                if time.time() - began > 200:
                    raise
                continue
            if warned:
                metrics.setdefault("donma", []).append(round(time.time() - began))
                warned = False
            if reply.get("id") == number:
                if "error" in reply:
                    raise RuntimeError(f"{method}: {reply['error']}")
                return reply["result"]

    def eval(self, expression):
        reply = self.send(
            "Runtime.evaluate",
            expression=expression,
            awaitPromise=True,
            returnByValue=True,
            userGesture=True,
        )
        if "exceptionDetails" in reply:
            raise RuntimeError(json.dumps(reply["exceptionDetails"])[:300])
        return reply["result"].get("value")

    def screenshot(self, name):
        data = self.send("Page.captureScreenshot")["data"]
        (OUT / name).write_bytes(base64.b64decode(data))


def targets():
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=2) as reply:
            return [t for t in json.load(reply) if t["type"] in ("page", "webview")]
    except OSError:
        return []


def diagnose():
    lines = [f"yönetici: {ctypes.windll.shell32.IsUserAnAdmin()}"]
    for process in psutil.process_iter(["name", "cmdline"]):
        if (process.info["name"] or "").lower() == "msedgewebview2.exe":
            line = " ".join(process.info["cmdline"] or [])
            if "--type=" not in line:
                lines.append(line)
    lines += [str(c.laddr) for c in psutil.net_connections("tcp") if c.status == "LISTEN" and c.laddr.port > 9000]
    try:
        lines.append(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=3).read().decode())
    except OSError as error:
        lines.append(repr(error))
    (OUT / "teshis.txt").write_text("\n".join(lines), "utf-8")


def connect(part):
    """Adresinde `part` geçen sayfaya bağlanır."""
    found = wait(lambda: next((t for t in targets() if part in t["url"] and ("pop.html" in part or "/pop.html" not in t["url"])), None), 30, 0.1)
    if not found:
        diagnose()
        raise RuntimeError(f"{part} sayfası bulunamadı: {[t['url'] for t in targets()]}")
    return Page(found)


def cold_starts():
    """Yeni kurulan Bounce'un ikinci açılışı: uzantı yerleşirken arayüz boş kalmamalı."""
    local = Path(os.environ["LOCALAPPDATA"]) / DATA.name
    # Uzantı dosyaları da siliniyor; Bounce onları ilk kuruluştaki gibi yeniden koymalı.
    kept = json.loads((DATA / "settings.json").read_text("utf-8"))
    kept = json.dumps({name: value for name, value in kept.items() if name not in ("starter_extensions", "extensions_seen")}).encode()
    results = []
    for turn in range(16 if ONLY == ["İlk açılışlar"] else 2):
        shutil.rmtree(local, ignore_errors=True)
        (DATA / "settings.json").write_bytes(kept)
        line = []
        # İlki yepyeni profilde; tek sayılı turlarda uzantı yerleşirken kapatılır.
        for stay in (0.5 if turn % 2 else 7, 2):
            app, started = launch()
            page = connect("tauri.localhost")
            ready = until(page, "Boolean(document.getElementById('studio'))", 25)
            line.append(round(time.perf_counter() - started, 1) if ready else "BOŞ")
            if not ready:
                line.append(page.eval("[document.URL, document.readyState, document.documentElement.outerHTML.slice(0, 900)]"))
                stuck("boş açılış", {"tur": turn})
                page.send("Page.navigate", url="http://tauri.localhost/index.html")
                line.append(["yeniden", bool(until(connect("tauri.localhost"), "Boolean(document.getElementById('studio'))", 15))])
            time.sleep(stay)
            stop(app)
        results.append(line)
        print(turn, line, flush=True)
    metrics["ilk_acilislar"] = results
    # Arayüzün süreci çökünce sayfa kendiliğinden geri gelmeli.
    app, _ = launch()
    page = connect("tauri.localhost")
    until(page, "Boolean(document.getElementById('studio'))", 25)
    page.ws.send(json.dumps({"id": 9999, "method": "Page.crash"}))
    time.sleep(3)
    back = False
    for _ in range(10):
        try:
            back = back or bool(until(connect("tauri.localhost"), "Boolean(document.querySelector('.web-tabs')?.style.getPropertyValue('--count'))", 2))
        except Exception:
            time.sleep(1)
        if back:
            break
    check("Çöken arayüz geri geliyor", back)
    stop(app)
    check("İlk açılışlarda arayüz hep geliyor", all(isinstance(one, float) and one < 15 for line in results for one in line), results)


def studio():
    """Arayüze bağlanır ve stüdyoyu öne getirir; Bounce sekmelerle açılır."""
    ui = connect("tauri.localhost")
    if not until(ui, "Boolean(document.querySelector('.web-tabs')?.style.getPropertyValue('--count'))", 25):
        stuck("arayüz boş", {})
        raise RuntimeError(f"arayüz gelmedi: {ui.eval('[document.URL, document.readyState, document.documentElement.outerHTML.slice(0, 900)]')}")
    ui.eval("document.getElementById('studio').click()")
    return ui


TABS = "import('/js/browser/tabs.js')"


def invoke(page, command, **arguments):
    return page.eval(f"__TAURI_INTERNALS__.invoke({command!r}, {json.dumps(arguments)})")


def click(page, text):
    """Üstünde tam olarak bu yazan (ya da bu adı taşıyan) düğmeye basar."""
    return page.eval(
        f"""(() => {{ const b = [...document.querySelectorAll('button')].find(b =>
        (b.innerText.trim() === {json.dumps(text)} || b.ariaLabel === {json.dumps(text)}) && !b.disabled);
        b?.click(); return Boolean(b); }})()"""
    )


def more(page):
    """Menüden kaldırılmış sayfa varsa "Daha fazla"nın altını açar."""
    page.eval("(() => { const b = document.querySelector('.more-pages'); if (b && b.ariaExpanded !== 'true') b.click(); })()")


def until(page, expression, timeout=10):
    return wait(lambda: page.eval(expression), timeout, 0.05)


def write_song(path, bpm=140, seconds=24, lead=0.5, slow=False):
    """Kick, hi-hat ve Fa minör akorlardan basit bir parça."""
    rate, beat = 44_100, 60 / bpm
    data = array.array("h", bytes(int(rate * (seconds + lead)) * 4))
    chords = [(53, 56, 60), (49, 53, 56), (56, 60, 63), (51, 55, 58)]
    for i in range(int(rate * seconds)):
        t = i / rate
        since = t % beat
        chord = chords[int(t / beat / 4) % 4]
        x = 0.5 * math.sin(2 * math.pi * 55 * since) * math.exp(-14 * since)
        x += sum(0.09 * math.sin(2 * math.pi * 440 * 2 ** ((n - 69) / 12) * t) for n in chord)
        value = int(max(-1, min(1, x)) * 30_000)
        at = (i + int(rate * lead)) * 2
        data[at] = data[at + 1] = value
    with open(path, "wb") as raw, wave.open(raw, "wb") as out:
        out.setnchannels(2)
        out.setsampwidth(2)
        out.setframerate(rate)
        content = data.tobytes()
        # DAW gibi parça parça yazar; Bounce yarım dosyayı bitmiş sanmamalı.
        step = len(content) // 5
        for start in range(0, len(content), step):
            out.writeframes(content[start : start + step])
            raw.flush()
            if slow:
                time.sleep(0.8)


BUSY = """
(() => {
  const c = document.createElement('canvas'); c.width = 800; c.height = 400;
  document.body.append(c); const g = c.getContext('2d'); let t = 0; window.__frames = 0;
  const draw = () => { t += 0.03; window.__frames++; g.fillStyle = '#14151a'; g.fillRect(0, 0, 800, 400);
    g.fillStyle = '#d4f53c';
    for (let i = 0; i < 100; i++) { const h = 180 * Math.abs(Math.sin(t + i / 8)); g.fillRect(i * 8, 200 - h, 5, h * 2); }
    requestAnimationFrame(draw); };
  draw();
})()
"""

TONE = """
(async () => {
  const rate = 8000, n = rate * 60, b = new DataView(new ArrayBuffer(44 + n * 2));
  const s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt ');
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true);
  b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data');
  b.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, 3000 * Math.sin(i / 3), true);
  const a = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' })));
  window.__a = a; window.__next = 0;
  navigator.mediaSession.setActionHandler('nexttrack', () => window.__next++);
  await a.play();
  return a.duration;
})()
"""


TONE = """
(async () => {
  const rate = 8000, n = rate * 90, b = new DataView(new ArrayBuffer(44 + n * 2));
  const s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt ');
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true);
  b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data');
  b.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, 3000 * Math.sin(i / 3), true);
  const a = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' })));
  window.__a = a; window.__next = 0;
  navigator.mediaSession.setActionHandler('nexttrack', () => window.__next++);
  await a.play();
  return a.duration;
})()
"""


def start_times():
    times = []
    for _ in range(5):
        app, started = launch()
        shown = wait(lambda: visible(app.pid), 30)
        times.append(round((time.perf_counter() - started) * 1000) if shown else None)
        time.sleep(3)
        stop(app)
    metrics["acilis_ms"] = times
    check("Pencere 1 saniyeden hızlı açılıyor", all(t and t < 1000 for t in times), times)

    app, started = launch()
    ui = studio()
    ready = until(ui, "document.querySelectorAll('.tracks tbody tr').length > 0", 20)
    metrics["kutuphane_hazir_ms"] = round((time.perf_counter() - started) * 1000)
    check("Kütüphane açılıyor", ready, f"{metrics['kutuphane_hazir_ms']} ms")
    stop(app)


def hidden_start():
    app, _ = launch("--hidden")
    time.sleep(5)
    check("--hidden ile pencere görünmüyor", app.poll() is None and not visible(app.pid))
    stop(app)


def show(pid):
    if not visible(pid):
        press("ctrl", "alt", "B")
        wait(lambda: visible(pid), 5)
        time.sleep(1)


def close_to_tray(pid):
    user32.PostMessageW(main_window(pid), WM_CLOSE, 0, 0)
    return wait(lambda: not visible(pid), 5)


ROWS = "[...document.querySelectorAll('.tracks tbody tr')].map(r => r.innerText.replace(/\\s+/g, ' '))"


def open_song(ui, name, action):
    """Kütüphanede şarkıya tıklar, yanında açılan paneldeki düğmeye basar."""
    click(ui, "Kütüphane")
    until(ui, f"{ROWS}.some(r => r.includes({json.dumps(name)}))", 15)
    ui.eval(f"[...document.querySelectorAll('.tracks tbody tr')].find(r => r.innerText.includes({json.dumps(name)})).querySelector('.name').click()")
    until(ui, "Boolean(document.querySelector('.song-side:not([hidden]) .song-acts'))", 5)
    return click(ui, action)


def library():
    app, _ = launch()
    ui = studio()
    until(ui, f"{ROWS}.length === 2 && !{ROWS}.join().includes('Ölçülüyor')", 30)
    rows = ui.eval(ROWS)
    song = next((r for r in rows if "gece_v1" in r), "")
    check("BPM ve ton doğru ölçülüyor", " 140 " in song and "Fm " in song, song)
    speech = next((r for r in rows if "jfk.mp3" in r), "")
    check("MP3 açılıyor", "0:1" in speech, speech)
    grab("kutuphane.png")

    # Export takibi
    before = time.perf_counter()
    write_song(MUSIC / "gece_v2.wav", slow=True)
    written = time.perf_counter()
    early = "gece_v2" in " ".join(ui.eval(ROWS))
    seen = until(ui, f"{ROWS}.some(r => r.includes('gece_v2') && r.includes(' 140 '))", 15)
    metrics["export_gorulme_ms"] = round((time.perf_counter() - written) * 1000)
    check("Yeni export kendiliğinden geliyor", seen and not early, f"yazma bittikten {metrics['export_gorulme_ms']} ms sonra ({written - before:.0f} sn yazıldı)")
    grab("yeni-export.png")

    # Editör
    path = str(MUSIC / "gece_v1.wav")
    ui.eval("[...document.querySelectorAll('.tracks tbody tr')].find(r => r.innerText.includes('gece_v1')).querySelector('.name').click()")
    time.sleep(0.5)
    grab("sarki-paneli.png")
    started = time.perf_counter()
    click(ui, "Kes ve sözlerini düzenle")
    until(ui, "[...document.querySelectorAll('button')].some(b => b.innerText === 'Otomatik kes' && !b.disabled)", 15)
    metrics["editor_acilis_ms"] = round((time.perf_counter() - started) * 1000)
    click(ui, "Otomatik kes")
    click(ui, "Baş ve son boşluğu at")
    time.sleep(1.2)
    clips = (invoke(ui, "project_load", path=path) or {}).get("clips", [])
    check("Baştaki boşluk atılıyor ve kaydediliyor", len(clips) == 1 and 0.45 < clips[0]["start"] < 0.52, clips)
    click(ui, "Çal")
    time.sleep(2)
    clock = ui.eval("document.querySelector('.wave').parentElement.nextElementSibling.innerText")
    check("Editörde çalıyor", "0:01" in clock or "0:02" in clock, clock.split("\n")[0])
    grab("editor.png")
    # Şarkının sesi: çalarken değişir, kaydolur, dışa aktarılana da işler
    click(ui, "Slowed + reverb")
    time.sleep(1.2)
    sound = (invoke(ui, "project_load", path=path) or {}).get("sound") or {}
    check("Slowed çalarken açılıyor ve kaydediliyor", sound.get("speed") == 0.85 and ui.eval("Boolean(document.querySelector('[aria-label=\"Duraklat\"]'))"), sound)
    click(ui, "-9 LUFS")
    reached = until(ui, "/Çıkacak ses: .*/.exec(document.querySelector('.sound').innerText)?.[0]", 30)
    grab("editor-ses.png")
    clips, sound = (invoke(ui, "project_load", path=path)[key] for key in ("clips", "sound"))
    folder = OUT.resolve() / "sesli"
    folder.mkdir(exist_ok=True)
    made = invoke(ui, "track_export", path=path, clips=clips, sound=sound, format="wav24", name="slowed", tags=None, cover=None, folder=str(folder))
    heard, rate = soundfile.read(made, always_2d=True)
    length, wanted = len(heard) / rate, sum(clip["end"] - clip["start"] for clip in clips) / 0.85 + 3
    check("Ses ayarı dosyaya işliyor, tepe tavanı aşmıyor", abs(length - wanted) < 0.05 and abs(heard).max() < 0.892, [reached, round(length, 2), round(wanted, 2), float(abs(heard).max())])
    click(ui, "Sıfırla")
    click(ui, "Duraklat")

    # Sözler, düğmelerine basılarak: küçük model iner, gerçek bir konuşma çözülür
    open_song(ui, "jfk", "Kes ve sözlerini düzenle")
    box = "document.querySelector('[aria-label=\"Söz kalitesi\"]')"
    until(ui, f"{box}?.options.length > 0", 15)
    names = ui.eval(f"[...({box}?.options ?? [])].map(o => o.innerText)")
    check("Söz kaliteleri listeleniyor", len(names) == 3 and names[0].startswith("En doğru"), names)
    for label, value in (("Söz kalitesi", "hizli"), ("Şarkının dili", "en")):
        ui.eval(f"(() => {{ const s = document.querySelector('[aria-label=\"{label}\"]'); s.value = '{value}'; s.dispatchEvent(new Event('change')); }})()")
    started = time.perf_counter()
    click(ui, "Sözleri çıkar")
    until(ui, "document.querySelector('dialog[open]')?.innerText.includes('Söz modelleri')", 10)
    time.sleep(0.5)
    grab("soz-indirme.png")
    click(ui, "İndir")
    wait(lambda: ui.eval("document.querySelectorAll('.line p').length > 0 || document.querySelector('#toasts').innerText"), 420, 0.5)
    metrics["soz_cikarma_sn"] = round(time.perf_counter() - started, 1)
    time.sleep(1.5)
    grab("sozler.png")
    shown = ui.eval("[...document.querySelectorAll('.line p')].map(p => p.innerText).join(' ')")
    found = (invoke(ui, "project_load", path=str(MUSIC / "jfk.mp3")) or {}).get("lyrics")
    check("Sözleri çıkar düğmesi sözleri yazıyor ve saklıyor", "your country" in shown.lower() and found, [shown, ui.eval("document.querySelector('#toasts').innerText")])
    words = [word for line in found["lines"] for word in line]
    text = " ".join(word["text"] for word in words)
    ordered = all(a["start"] <= b["start"] + 0.01 for a, b in zip(words, words[1:]))
    check("Sözler doğru çıkıyor", "ask not what your country can do for you" in text.lower().replace(",", ""), text)
    check("Kelime zamanları sıralı ve şarkının içinde", ordered and words[-1]["end"] < 11.5, [words[0], words[-1]])
    (OUT / "sozler.json").write_text(json.dumps(found, ensure_ascii=False, indent=1), "utf-8")

    # Elde olan söz: yazım birebir kalmalı, bir kez yazılan satır da yerini bulmalı
    given = "And so, my fellow AMERICANS\nask not what your country can do for you\nAsk what you can do for your Country!"
    placed = invoke_long(ui, "lyrics_start", path=str(MUSIC / "jfk.mp3"), quality="hizli", language="en", text=given)
    kept = "\n".join(" ".join(word["text"] for word in line) for line in placed["lines"])
    check("Yapıştırılan söz birebir kalıyor", kept == given and placed["fit"] > 0.7, kept)

    # Kapak
    click(ui, "Kapak")
    time.sleep(0.5)
    click(ui, "Renk ekle")
    click(ui, "Yazı ekle")
    time.sleep(1)
    grab("kapak.png")
    check("Kapak editörü açılıyor", ui.eval("document.querySelectorAll('.layers button').length") == 2)
    stop(app)


MAKE_SHORTS = """
(async folder => {
  const call = __TAURI_INTERNALS__.invoke;
  const [{ load }, plan, footage, render, scenes, look, archive] = await Promise.all(
    ['audio', 'shorts/plan', 'shorts/footage', 'shorts/render', 'shorts/scenes', 'shorts/look', 'shorts/archive'].map(name => import(`/js/${name}.js`)));
  const track = (await call('tracks_list', {})).find(t => t.name === 'gece_v1.wav');
  const buffer = await load(track);
  const part = { start: 0.5, end: 6.5 };
  const word = (text, start) => ({ text, start, end: start + 0.4 });
  const scene = { part, buffer, label: 'gece', language: 'tr', beats: plan.beatsOf(track.analysis, part).beats,
    lines: [[word('gece', 0.5), word('uzun', 1), word('yollar', 1.5)], [word('şehir', 3), word('ışığı', 3.5)]] };
  const make = async (name, clips, look, caption) => {
    const [version] = plan.makeBatch(1, 7, { captions: [caption], looks: [look], framings: ['genis'], edits: ['vurus'], paces: ['yogun'], analysis: track.analysis, part, pools: [{ id: 'x', clips }] });
    const began = performance.now();
    const blob = await render.exportVersion(version, scene, clips);
    const seconds = (performance.now() - began) / 1000;
    const path = await call('file_write', new Uint8Array(await blob.arrayBuffer()), { headers: { 'x-folder': encodeURIComponent(folder), 'x-name': encodeURIComponent(name) } });
    return { path, seconds: Math.round(seconds * 10) / 10, mb: Math.round(blob.size / 1e5) / 10 };
  };
  const first = await make('ilk.mp4', ['yol', 'tunel', 'konser'].map(scenes.sceneClip), 'termal', 'damga');
  // Az önce yazılan video, klip olarak geri alınır.
  const [file] = await call('media_allow', { paths: [first.path] });
  const began = performance.now();
  const clip = await footage.importClip(file);
  const importing = Math.round(performance.now() - began);
  const second = await make('../şort: 1.mp4', [clip], 'gumus', 'satir');
  // Bütün sahneler bu ekran kartında derlenip çiziliyor mu?
  const still = { x: 0, y: 0, zoom: 1, turn: 0, split: 0, slide: 0, flash: 0 };
  const broken = [];
  for (const id of new Set(scenes.PACKS.flatMap(([, , ids]) => ids))) {
    try { if (!look.stageFor(216).draw({ scene: id, seed: 1, time: 2 }, 384, 216, { look: 'dv', move: still, flip: false, frame: 1 })) broken.push(id); } catch (error) { broken.push(`${id}: ${error.message.slice(0, 200)}`); }
  }
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
  const card = gl && gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  // Ücretsiz arşiv: ara, en kısa klibi indir, aç.
  let net;
  try {
    const { found } = await archive.search('sea waves');
    const one = found.sort((a, b) => a.seconds - b.seconds)[0];
    const file = await call('clip_fetch', { url: one.url, name: one.name, credit: one.credit });
    net = { found: found.length, file: file.name, opened: (await footage.importClip(file, () => {}, 1)).segments.length };
  } catch (error) { net = { error: String(error) }; }
  const outside = await call('clip_fetch', { url: 'https://example.com/a.webm', name: 'a', credit: '' }).then(() => 'indi', () => 'red');
  const refused = await call('media_allow', { paths: ['C:\\\\Windows\\\\win.ini'] });
  return { first, second, importing, segments: clip.segments.length, refused: refused.length, broken, card, net, outside };
})
"""


FRAMES = """
(async (save, folder) => {
  const [{ importClip }, { withFilm }, { exportVersion }, { writeMp4 }, theatre, hits, plan] = await Promise.all(
    ['shorts/footage', 'shorts/film', 'shorts/render', 'shorts/mp4', 'shorts/footage', 'shorts/hits', 'shorts/plan'].map(name => import(`/js/${name}.js`)));
  // Her karesinde kendi numarası yazan video: üstte sekiz göz kare numarası, altta üç göz klip numarası.
  const box = (b, y) => [160 + b * 40, y, 40, 80];
  const make = async (name, fps, id) => {
    const canvas = new OffscreenCanvas(640, 360), g = canvas.getContext('2d'), track = { scale: fps, samples: [], video: { width: 640, height: 360 }, store: { parts: [], flush() {} } };
    const encoder = new VideoEncoder({ output(chunk, meta) {
      const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
      track.samples.push({ size: data.length, duration: 1, key: chunk.type === 'key' }); track.store.parts.push(new Blob([data]));
      const own = meta?.decoderConfig?.description; if (own) track.video.description = new Uint8Array(own.buffer ?? own);
    }, error(error) { throw error; } });
    encoder.configure({ codec: 'avc1.42001f', width: 640, height: 360, framerate: fps, bitrate: 2e6, avc: { format: 'avc' } });
    for (let n = 0; n < fps * 4; n++) {
      g.fillStyle = '#505050'; g.fillRect(0, 0, 640, 360);
      for (let b = 0; b < 8; b++) { g.fillStyle = (n >> (7 - b)) & 1 ? '#f0f0f0' : '#101010'; g.fillRect(...box(b, 110)); }
      for (let b = 0; b < 3; b++) { g.fillStyle = (id >> (2 - b)) & 1 ? '#f0f0f0' : '#101010'; g.fillRect(...box(b, 200)); }
      const frame = new VideoFrame(canvas, { timestamp: Math.round(n * 1e6 / fps) }); encoder.encode(frame, { keyFrame: n % 50 === 0 }); frame.close();
    }
    await encoder.flush(); encoder.close();
    return save(folder, name, writeMp4([track]));
  };
  const clips = [];
  for (const [i, fps] of [24, 25, 30, 50].entries()) { const path = await make(`kare${fps}.mp4`, fps, i + 1); clips.push(await importClip({ path, name: `kare${fps}.mp4` }, () => {}, 1)); }
  const rate = 48000, buffer = new AudioBuffer({ length: rate * 5, sampleRate: rate, numberOfChannels: 1 }), sound = buffer.getChannelData(0);
  // Vuruşlar bilerek kare başlarına denk gelmiyor.
  const real = [0.5, 1.137, 1.774, 2.411, 3.048, 3.685, 4.322];
  for (const at of real) for (let i = 0; i < rate * 0.15; i++) sound[Math.round(at * rate) + i] = 0.8 * Math.sin(i / 6 / (1 + i / 3000)) * Math.exp(-i / 1800);
  const part = { start: 0, end: 4.8 }, found = hits.hitsIn(buffer, part);
  const late = real.map(at => Math.round((found.reduce((a, b) => Math.abs(b.at - at) < Math.abs(a - at) ? b.at : a, 9) - at) * 1000));
  const cuts = [0, ...found.map(hit => hit.at)].slice(0, 8).map((at, i) => ({ at, clip: clips[i % 4].id, segment: 0, flip: false }));
  const version = { id: 1, seed: 5, caption: 'yok', look: 'sade', framing: 'genis', edit: 'sert', size: 1, height: 0.5, cuts };
  const scene = { part, buffer, label: '', language: 'tr', beats: [], lines: [] };
  const began = performance.now(), blob = await exportVersion(version, scene, clips), seconds = (performance.now() - began) / 1000;
  const path = await save(folder, 'kareler.mp4', blob);
  // Çıkan dosya geri okunur, her karedeki numara sayılır.
  const seen = [], g = new OffscreenCanvas(540, 304).getContext('2d', { willReadFrequently: true });
  await withFilm(path, async film => {
    const strand = film.strand(0);
    for (let n = 0; n < 144; n++) await strand.frame(n, (sample, index) => {
      if (index !== n) return;
      sample.draw(g, 0, 656, 1080, 608, 0, 0, 540, 304);
      const bit = (b, y) => g.getImageData(Math.round(((180 + b * 40) / 640 - 0.5) * 1.045 * 540 + 270), Math.round((y / 360 - 0.5) * 1.045 * 304 + 152), 3, 3).data[4] > 128;
      let number = 0, id = 0;
      for (let b = 0; b < 8; b++) number |= bit(b, 150) << (7 - b);
      for (let b = 0; b < 3; b++) id |= bit(b, 240) << (2 - b);
      seen.push([id, number]);
    });
    strand.close();
  });
  const steps = [], shown = [0];
  for (let i = 1; i < seen.length; i++) { if (seen[i][0] === seen[i - 1][0]) steps.push(seen[i][1] - seen[i - 1][1] - (seen[i][0] === 4 ? 1 : 0)); else shown.push(i / 30); }
  // Önizleme: sekiz ekran aynı anda, saniyede kaç ayrı kare?
  const house = theatre.makeTheatre().stock(clips), got = Array.from({ length: 8 }, () => new Set()), start = performance.now();
  let busy = 0, turns = 0;
  while (performance.now() - start < 3000) {
    const t = (performance.now() - start) / 1000, a = performance.now();
    got.forEach((set, i) => { const image = house.room(i)({ at: 0, clip: clips[i % 3].id, segment: 0 }, t % 2.4, t); if (image instanceof VideoFrame) set.add(`${Math.floor(t / 2.4)}:${image.timestamp}`); });
    busy += performance.now() - a; turns++;
    await new Promise(resolve => requestAnimationFrame(resolve));
  }
  house.close();
  return { late, repeated: steps.filter(step => step === 0).length, skipped: steps.filter(step => step > 1 || step < 0).length, frames: seen.length, cuts: cuts.map((cut, i) => Math.round(((shown[i] ?? 9) - cut.at) * 1000)), seconds: Math.round(seconds * 10) / 10, preview: got.map(set => Math.round(set.size / 3)), draws: Math.round(turns / 3), busy: Math.round(busy / 30) };
})
"""


SHOTS = """
(async () => {
  const [{ JOBS }, { lang }] = await Promise.all(['shorts/atolye', 'words'].map(name => import(`/js/${name}.js`)));
  // Dosyasız film: her kareyi `paint(g, saniye)` çizer.
  const film = (seconds, paint) => {
    const fps = 30, width = 320, height = 180, sheet = new OffscreenCanvas(width, height), g = sheet.getContext('2d');
    const show = (n, use) => { if (n >= seconds * fps) return null; paint(g, n / fps); return use({ timestamp: n / fps, draw: (to, ...place) => to.drawImage(sheet, ...(place.length === 4 ? [0, 0, width, height, ...place] : place)) }); };
    return { fps, width, height, seconds, key: async time => Math.floor(time), strand: start => ({
      frame: async (n, use) => show(Math.round(start * fps) + n, one => use(one, n)), at: async (time, use) => show(Math.floor(time * fps + 0.01), use), close() {} }) };
  };
  const room = (g, t) => { g.fillStyle = '#302a26'; g.fillRect(0, 0, 320, 180); g.fillStyle = '#a07a60'; g.fillRect(140 + 25 * Math.sin(t * 2.1), 50, 45, 110); };
  const quick = every => (g, t) => { const n = Math.floor(t / every); g.fillStyle = `hsl(${n * 137 % 360} 80% 50%)`; g.fillRect(0, 0, 320, 180); g.fillStyle = `hsl(${n * 71 % 360} 70% 30%)`; g.fillRect((n * 53 + t * 90) % 220, 20, 100, 130); };
  const count = async paint => (await JOBS.split(film(60, paint), { want: 10, trim: false, calm: false, seed: 1 }, () => {}, () => false)).shots.length;
  const edited = paint => JOBS.edited(film(60, paint), {}, () => {}, () => false);
  const worker = new Worker('/js/shorts/isci.js', { type: 'module', name: lang });
  const ready = await new Promise(resolve => { worker.onmessage = () => resolve(true); worker.onerror = event => resolve(event.message); setTimeout(resolve, 10000, 'sessiz'); });
  worker.terminate();
  return { room: await count(room), quick: await count(quick(0.7)), take: await edited(room), clip: await edited(quick(2)), ready };
})
"""


NEW_TOOLS = """
(async folder => {
  const call = __TAURI_INTERNALS__.invoke;
  const [{ load }, plan, render, scenes, ttf, fonts, camera] = await Promise.all(
    ['audio', 'shorts/plan', 'shorts/render', 'shorts/scenes', 'shorts/ttf', 'typefaces', 'shorts/camera'].map(name => import(`/js/${name}.js`)));
  const tracks = await call('tracks_list', {});
  const [speech, beat] = ['jfk.mp3', 'gece_v1.wav'].map(name => tracks.find(t => t.name === name));
  const buffer = await load(speech);
  const part = { start: 2.5, end: 8.5 };
  // Yeni ayarların hepsi açık bir video; sesi aynı zamanda "şarkıyla çekilmiş klip" yerine geçer.
  const clips = ['deniz', 'konser'].map(scenes.sceneClip);
  const [made] = plan.makeBatch(1, 3, { captions: ['altyazi'], looks: ['vurucu'], framings: ['kare'], edits: ['sert'], paces: ['sabit'], analysis: speech.analysis, part, pools: [{ id: 'x', clips }] });
  const version = { ...made, back: 'bulanik', zoom: 0.8, reveal: 'satir', caps: 'buyuk', color: 'ters', tune: { hue: 40, grain: 50, vignette: 60 }, fx: { shake: 40, flash: 50, split: 30, pulse: 40 }, hook: { text: 'üst yazı', size: 1.4, color: '#ffd84d' } };
  const scene = { part, buffer, label: '', language: 'tr', beats: plan.beatsOf(speech.analysis, part).beats, lines: [[{ text: 'şimdi', start: 0.5, end: 1 }, { text: 'ışık', start: 1.2, end: 2 }]] };
  const blob = await render.exportVersion(version, scene, clips);
  const path = await call('file_write', new Uint8Array(await blob.arrayBuffer()), { headers: { 'x-folder': encodeURIComponent(folder), 'x-name': encodeURIComponent('ayarlar.mp4') } });
  const began = performance.now();
  const sync = { ayni: await call('take_sync', { path, song: speech.path }), baska: await call('take_sync', { path, song: beat.path }), ms: Math.round(performance.now() - began) };

  const drawn = { A: [[[100, 0], [300, 700], [500, 0]], [[170, 260], [430, 260]]], S: [[[480, 620], [300, 700], [140, 540], [460, 220], [300, 0], [110, 90]]] };
  const saved = await fonts.saveFont('Deneme Yazısı', ttf.makeFont('Deneme Yazısı', drawn, 80));
  const g = new OffscreenCanvas(9, 9).getContext('2d');
  const wide = text => { g.font = '100px "Deneme Yazısı", monospace'; return Math.round(g.measureText(text).width); };
  const font = { saved, list: await call('fonts_list'), mine: wide('AAAA'), other: wide('ŞŞŞŞ') };
  await fonts.removeFont('Deneme Yazısı');
  font.after = await call('fonts_list');
  const bad = await call('font_read', { name: '../settings.json' }).then(() => 'okudu', () => 'red');

  const stage = document.createElement('div');
  document.body.append(stage);
  const take = await new Promise((resolve, reject) => {
    setTimeout(() => reject('kamera zaman aşımı: ' + stage.innerText), 40000);
    const leave = camera.openCamera({ stage, track: speech, part: { start: 2, end: 6 }, buffer, lines: () => [], close() {}, done: (file, at) => { leave(); resolve({ file, at }); } });
    const start = setInterval(() => { const button = stage.querySelector('button.main'); if (!button.disabled) { clearInterval(start); button.click(); } }, 200);
  });
  stage.remove();
  return { path, sync, font, bad, take };
})
"""


PACK_TOOLS = """
(async () => {
  const call = __TAURI_INTERNALS__.invoke;
  const [{ byTitle }, { FILMS }] = await Promise.all(['shorts/archive', 'shorts/sources'].map(name => import(`/js/${name}.js`)));
  const known = await byTitle(FILMS.flatMap(film => film.files));
  const films = Object.fromEntries(FILMS.map(film => [film.name, film.files.filter(file => known.has(file)).map(file => known.get(file).mb)]));
  const refuse = args => call('stock_search', args).then(() => 'kabul', error => String(error));
  const pexels = [await refuse({ site: 'pixabay', key: 'kisa', query: 'a', page: 1 }), await refuse({ site: 'pixabay', key: '1234567-' + 'a'.repeat(25), query: 'night city', page: 1 })];
  const song = (await call('tracks_list', {})).find(track => track.name === 'gece_v1.wav');
  const echoes = await call('song_echoes', { path: song.path, start: 1, end: 5 });
  const link = await call('link_open', { name: 'baska' }).then(() => 'açtı', () => 'red');
  return { films, pexels, echoes: Array.isArray(echoes), link };
})
"""


def shorts():
    app, _ = launch()
    ui = studio()
    until(ui, f"{ROWS}.length > 0", 20)
    time.sleep(1)
    target = OUT.resolve() / "video"
    target.mkdir(exist_ok=True)
    ui.eval(
        f"""void ({MAKE_SHORTS.strip()})({json.dumps(str(target))}).then(
        value => window.__done = {{ value }}, error => window.__done = {{ error: String(error?.stack ?? error) }})"""
    )
    made = wait(lambda: ui.eval("window.__done"), 420, 0.5) or {}
    if "error" in made or not made:
        raise RuntimeError(f"video üretilemedi: {made}")
    made = made["value"]
    metrics["short"] = made
    files = sorted(path.name for path in target.iterdir())
    check("Short üretiliyor ve kaydediliyor", len(files) == 2 and made["second"]["mb"] > 0.2, made)
    check("Dosya adı başka klasöre kaçamıyor", files == [".._şort_ 1.mp4", "ilk.mp4"], files)
    check("Görsel olmayan dosyaya izin verilmiyor", made["refused"] == 0)
    check("Hazır sahnelerin hepsi çiziliyor", bool(made["card"]) and not made["broken"], made["broken"])
    check("Ücretsiz arşivden klip iniyor ve açılıyor", made["net"].get("opened") == 1, made["net"])
    check("Arşiv dışından indirilmiyor", made["outside"] == "red")
    for i, path in enumerate(sorted(target.iterdir())):
        path.rename(target / f"video{i + 1}.mp4")

    ui.eval("delete window.__done")
    ui.eval(
        f"""void import('/js/backend.js').then(({{ writeFile }}) => ({FRAMES.strip()})(async (folder, name, blob) => {{ const path = await writeFile(folder, name, blob); await __TAURI_INTERNALS__.invoke("media_allow", {{ paths: [path] }}); return path; }}, {json.dumps(str(target))})).then(
        value => window.__done = {{ value }}, error => window.__done = {{ error: String(error?.stack ?? error) }})"""
    )
    frames = wait(lambda: ui.eval("window.__done"), 300, 0.5) or {}
    metrics["kareler"] = frames
    frames = frames.get("value") or {"late": [999], "repeated": 99, "skipped": 99, "frames": 0, "cuts": [999], "preview": [0]}
    check("Çıkan videoda kare tekrar etmiyor, atlamıyor", frames["frames"] >= 142 and frames["repeated"] == 0 and frames["skipped"] == 0, frames)
    check("Kesim duyulan vuruşa oturuyor", max(map(abs, frames["late"])) <= 8 and len(frames["cuts"]) == 8 and all(-28 <= one <= 14 for one in frames["cuts"]), [frames["late"], frames["cuts"]])
    check("Önizleme sekiz ekranda da akıyor", min(frames["preview"]) >= 18, [frames["preview"], frames.get("draws"), frames.get("busy")])
    for path in target.glob("kare*.mp4"):
        path.unlink()

    ui.eval("delete window.__done")
    ui.eval(
        f"""void ({SHOTS.strip()})().then(
        value => window.__done = {{ value }}, error => window.__done = {{ error: String(error?.stack ?? error) }})"""
    )
    shots = wait(lambda: ui.eval("window.__done"), 180, 0.5) or {}
    metrics["cekimler"] = shots
    found = shots.get("value") or {}
    check("Tek mekândan ve hızlı kurgudan da yeterince klip çıkıyor", found.get("room") == 10 and found.get("quick") == 10, shots)
    check("Kurgulanmış video kesmesiz çekimden ayrılıyor", found.get("clip") is True and found.get("take") is False, shots)
    check("Video işçisi açılıyor", found.get("ready") is True, shots)

    ui.eval("delete window.__done")
    ui.eval(
        f"""void ({NEW_TOOLS.strip()})({json.dumps(str(target))}).then(
        value => window.__done = {{ value }}, error => window.__done = {{ error: String(error?.stack ?? error) }})"""
    )
    tools = wait(lambda: ui.eval("window.__done"), 420, 0.5) or {}
    metrics["yeni_araclar"] = tools
    tools = tools.get("value") or {"sync": {}, "font": {}, "take": {}}
    sync, font, take = tools["sync"], tools["font"], tools["take"]
    check("Şarkıyla çekilen klip yerini buluyor", abs((sync.get("ayni") or 0) - 2.5) < 0.08 and sync.get("baska") is None, sync or metrics["yeni_araclar"])
    check("Çizilen yazı tipi kuruluyor", font.get("mine") != font.get("other") and font.get("list") == ["Deneme Yazısı.ttf"] and font.get("after") == [], font)
    check("Yazı tipi adıyla başka dosya okunamıyor", tools.get("bad") == "red")
    check("Kamera çekimi şarkının yerini biliyor", 0.7 < take.get("at", 0) < 2.1 and "Çekimleri" in take.get("file", {}).get("path", ""), take)
    if take.get("file"):
        shutil.copy(take["file"]["path"], target / "cekim.mp4")

    ui.eval("delete window.__done")
    ui.eval(
        f"""void ({PACK_TOOLS.strip()})().then(
        value => window.__done = {{ value }}, error => window.__done = {{ error: String(error?.stack ?? error) }})"""
    )
    tools = wait(lambda: ui.eval("window.__done"), 90, 0.5) or {}
    metrics["paket_araclari"] = tools
    tools = tools.get("value") or {"films": {}, "pexels": ["", ""]}
    missing = [name for name, files in tools["films"].items() if not files]
    check("Hazır filmlerin hepsi arşivde ve serbest", len(tools["films"]) > 15 and not missing, missing or tools["films"], required=len(missing) > 2)
    check("Yanlış Pixabay anahtarı anlaşılıyor", "eksik" in tools["pexels"][0] and "kabul etmedi" in tools["pexels"][1], tools["pexels"])
    check("Tekrar arama ve bağlantı komutları", tools.get("echoes") and tools.get("link") == "red", tools)

    click(ui, "Shorts")
    until(ui, "[...document.querySelectorAll('button')].some(b => b.innerText === 'Videoları üret' && !b.disabled)", 15)
    click(ui, "Seçtiğin yeri dinle")
    spots = []
    for _ in range(2):
        time.sleep(1)
        spots.append(ui.eval("parseFloat(document.querySelector('.needle').style.left)"))
    click(ui, "Durdur")
    check("Seçilen bölüm dinleniyor", spots[1] > spots[0] + 1, spots)
    edges = "[...document.querySelectorAll('.part-range input')].map(i => i.value)"
    write = lambda index, value: ui.eval(f"(() => {{ const box = document.querySelectorAll('.part-range input')[{index}]; box.value = '{value}'; box.onchange(); }})()")
    first = ui.eval(edges)[0]
    write(0, "0:02.3")
    write(1, "9,7")
    typed = ui.eval(edges)
    write(0, first)
    ui.eval("(() => { const list = document.querySelector('.part-range').nextElementSibling; list.value = '15'; list.onchange(); })()")
    check("Shorts bölümü istenen saniyeye ayarlanıyor", typed == ["0:02.3", "0:09.7"], typed)
    ui.eval("delete window.__done")
    ui.eval(
        """void (async () => {
        const [{ load }, mix] = await Promise.all(['audio', 'shorts/mix'].map(name => import(`/js/${name}.js`)));
        const buffer = await load((await __TAURI_INTERNALS__.invoke('tracks_list', {})).find(t => t.name === 'gece_v1.wav'));
        const sound = await mix.mixdown({ buffer, part: { start: 1, end: 7 }, loop: true, mix: { ...mix.PLAIN, speed: 0.8, echo: 0.4, bass: 6, even: true } });
        const sides = [0, 1].map(side => sound.getChannelData(side));
        return { seconds: sound.duration, lufs: mix.lufsOf(sides, sound.sampleRate), peak: sides.reduce((top, data) => data.reduce((a, b) => Math.max(a, Math.abs(b)), top), 0) };
        })().then(value => window.__done = { value }, error => window.__done = { error: String(error?.stack ?? error) })"""
    )
    mixed = wait(lambda: ui.eval("window.__done"), 30, 0.2) or {}
    sound = mixed.get("value") or {"seconds": 0, "lufs": 0, "peak": 9}
    check("Short’un ses ayarları uygulanıyor", abs(sound["seconds"] - 7.5) < 0.01 and -16 < sound["lufs"] < -13 and sound["peak"] < 0.9, mixed)
    click(ui, "Videoları üret")
    check("Paket seçilmeden paketler açılıyor", bool(until(ui, "document.querySelectorAll('.tile').length > 50", 10)))
    until(ui, "[...document.querySelectorAll('.tile .tag')].some(t => t.innerText.includes('MB'))", 20)
    time.sleep(3)
    grab("shorts-paketler.png")
    tile = "[...document.querySelectorAll('.tile')].find(t => t.innerText.includes('Coffee Run'))"
    began = time.time()
    ui.eval(f"{tile}.querySelector('.face').click()")
    time.sleep(1)
    wait(lambda: ui.eval(f"!{tile}.classList.contains('busy')"), 240, 0.5)
    label = ui.eval(f"{tile}.querySelector('.tag').innerText")
    metrics["film_paketi"] = {"saniye": round(time.time() - began), "sonuc": label}
    check("Film iniyor ve sahnelerine ayrılıyor", "klip" in label and int(label.split()[0]) >= 12, metrics["film_paketi"])
    ui.eval(f"{tile}.scrollIntoView({{ block: 'center' }})")
    time.sleep(1)
    grab("shorts-film.png")
    click(ui, "Videoları üret")
    time.sleep(4)
    grab("shorts.png")
    count = ui.eval("document.querySelectorAll('.wall figure').length")
    check("Shorts ekranı videoları gösteriyor", count == 8, count)
    metrics["shorts_onizleme"] = usage(app.pid, 5)
    ui.eval("document.querySelector('.wall figure button').click()")
    time.sleep(2)
    grab("shorts-duzenle.png")
    lanes = ui.eval("[document.querySelectorAll('.shot').length, document.querySelectorAll('.looks button, .shots button').length, document.querySelectorAll('.styles button').length]")
    check("Video editörü açılıyor", min(lanes) > 1, lanes)
    kept = invoke(ui, "data_load", name="shorts")
    check("Çalışma kendiliğinden saklanıyor", bool(kept) and len(kept["works"][0]["versions"]) == 8)

    # Sözleri boşlukla oturtma: video 0,3x akarken her sözde boşluk.
    click(ui, "Sözleri boşlukla oturt")
    until(ui, "Boolean(document.querySelector('.tap .switch'))", 10)
    if not ui.eval("Boolean(document.querySelector('.tap textarea'))"):
        click(ui, "Sözü düzelt")
    ui.eval("document.querySelector('.tap textarea').value = 'bir iki üç\\ndört beş altı'")
    click(ui, "Başla")
    pressed = []
    for gap in (1.0, 0.8, 1.2, 0.7, 1.0, 0.9):
        time.sleep(gap)
        pressed.append(time.perf_counter())
        for kind in ("keyDown", "keyUp"):
            ui.send("Input.dispatchKeyEvent", type=kind, key=" ", code="Space", windowsVirtualKeyCode=32)
        if len(pressed) == 4:
            grab("shorts-bosluk.png")
    until(ui, "document.querySelector('.tap').dataset.state === 'sonuc'", 10)
    click(ui, "Kaydet")
    time.sleep(1.5)
    saved = invoke(ui, "project_load", path=kept["works"][0]["path"]) or {}
    lines = (saved.get("lyrics") or {}).get("lines", [])
    mine = [line for line in lines if line[0]["text"] in ("bir", "dört")]
    times = [word["start"] for line in mine for word in line]
    wanted = [0.3 * (b - a) for a, b in zip(pressed, pressed[1:])]
    found = [b - a for a, b in zip(times, times[1:])]
    check("Boşlukla basılan sözler yerine oturuyor", [len(line) for line in mine] == [3, 3] and all(abs(a - b) < 0.07 for a, b in zip(found, wanted)), {"bulunan": found, "beklenen": wanted})
    click(ui, "Bütün videolar")
    click(ui, "Paket seç")
    click(ui, "Arşivde ara")
    until(ui, "document.querySelectorAll('.archive-list img').length > 0", 20)
    time.sleep(3)
    grab("shorts-arsiv.png")
    seen = ui.eval("[...document.querySelectorAll('.archive-list img')].filter(i => i.naturalWidth > 0).length")
    check("Arşiv resimleri görünüyor", seen > 0, seen)
    stop(app)


def visualizer():
    app, _ = launch()
    ui = studio()
    until(ui, f"{ROWS}.length > 0", 20)
    ui.eval("localStorage.setItem('visual', JSON.stringify({ look: 'tunnel', aspect: '9:16', length: '15', fps: 30 }))")
    click(ui, "Visualizer")
    desk = "document.querySelector('.visual iframe')?.contentWindow"
    ready = until(ui, f"{desk}?.signalform?.audio.media?.duration > 5 && {desk}?.signalform?.stage.widgets.length === 1", 40)
    check("Visualizer açılıyor, şarkı çalıyor", bool(ready), ui.eval(f"[{desk}?.signalform?.audio.trackName, {desk}?.signalform?.stage.widgets.map(w => w.module)]"))
    time.sleep(4)
    grab("gorsel.png")
    metrics["gorsel_canli"] = usage(app.pid, 5)
    folder = OUT.resolve() / "video" / "gorsel"
    folder.mkdir(parents=True, exist_ok=True)
    ui.eval(f"void import('/js/visual.js').then(({{ where }}) => {{ where.pick = async () => {json.dumps(str(folder))}; window.__hazir = 1; }})")
    until(ui, "window.__hazir", 5)
    began = time.time()
    click(ui, "Videoyu kaydet")
    until(ui, "document.querySelector('#jobs .job')", 10)
    click(ui, "Kütüphane")
    time.sleep(3)
    behind = ui.eval("document.querySelector('#jobs .job progress')?.value")
    check("Video sayfadan çıkınca da sürüyor", bool(behind), behind)
    click(ui, "Visualizer")
    made = wait(lambda: list(folder.glob("*.mp4")) and ui.eval("!document.querySelector('.visual .exporting')"), 420, 0.5)
    seconds = round(time.time() - began, 1)
    files = [(path.name, path.stat().st_size) for path in folder.glob("*.mp4")]
    seen = ui.eval(
        f"""(async path => {{ await __TAURI_INTERNALS__.invoke('media_allow', {{ paths: [path] }}); const video = document.createElement('video'); video.muted = true; video.src = __TAURI_INTERNALS__.convertFileSrc(path);
        await new Promise((ok, no) => {{ video.onloadeddata = ok; video.onerror = () => no(video.error?.message); }}); return [video.videoWidth, video.videoHeight, Math.round(video.duration * 10) / 10]; }})({json.dumps(str(folder / files[0][0]))})"""
    ) if files else None
    metrics["gorsel_video"] = {"saniye": seconds, "dosya": files, "boyut": seen}
    check("Visualizer videosu çıkıyor ve açılıyor", bool(made) and seen and seen[:2] == [1080, 1920] and 10.8 < seen[2] < 15.3, metrics["gorsel_video"])
    click(ui, "Gelişmiş")
    until(ui, f"{desk}?.signalform?.audio.media?.duration > 5", 40)
    time.sleep(3)
    grab("gorsel-masa.png")
    check("Signalform masası açılıyor", ui.eval(f"{desk}.document.querySelectorAll('.tiles button, .tiles .tile').length") >= 18)
    click(ui, "Basit")
    stop(app)


MAKE_BEAT = """
(async folder => {
  const call = __TAURI_INTERNALS__.invoke;
  const [video, text, pdf, backend] = await Promise.all(['beat/video', 'beat/text', 'beat/pdf', 'backend'].map(name => import(`/js/${name}.js`)));
  const track = (await call('tracks_list', {})).find(t => t.name === 'gece_v1.wav');
  const short = { ...track, analysis: { ...track.analysis, seconds: 2 } };
  const beat = { ...text.newBeat(track), types: 'Travis Scott' };
  // Etiket yerine kısa bir ses dosyası: kütüphanedeki konuşma.
  const speech = (await call('tracks_list', {})).find(t => t.name === 'jfk.mp3');
  const profile = { ...text.PROFILE, producer: 'Kuzu', tag: { path: speech.path } };
  const film = await video.makeVideo(beat, profile, short, false, {});
  const path = await backend.writeFile(folder, 'beat.mp4', film);
  // Gelişmiş ayarların hepsi birlikte: halka dalga, plak kapak, ince renk, 1440p.
  const cover = new OffscreenCanvas(64, 64);
  cover.getContext('2d').fillRect(0, 0, 40, 40);
  const art = await backend.writeFile(folder, 'kapak.png', await cover.convertToBlob());
  const rich = { ...beat, pro: { wave: { kind: 'halka' }, cover: { on: true, path: art, shape: 'plak', spin: true }, progress: 'alt', tune: { warmth: 30, grain: 40 }, fx: { pulse: 60 }, text: { mode: 'bas', seconds: 2, height: 0.86 }, quality: '1440' } };
  const pro = await backend.writeFile(folder, 'beat-pro.mp4', await video.makeVideo(rich, profile, short, false, {}));
  // 16 MB'tan büyük dosya parça parça yazılır.
  const big = await backend.writeFile(folder, 'büyük.bin', new Blob([new Uint8Array(17 << 20), 'son']));
  const contract = await backend.writeFile(folder, 'sözleşme.pdf', await pdf.makePdf(text.fill(text.PROFILE.contract, { buyer: 'Ayşe Öğütçü', name: beat.name, producer: 'Kuzu' }), 'Sözleşme'));
  const wrong = await call('data_save', { name: '../kacis', value: 1 }).then(() => 'yazdı', () => 'red');
  return { path, pro, big, contract, wrong, texts: text.textsOf(beat, profile) };
})
"""


def beats():
    app, _ = launch()
    ui = studio()
    until(ui, f"{ROWS}.length > 0", 20)
    time.sleep(1)
    target = OUT.resolve() / "beat"
    target.mkdir(exist_ok=True)
    ui.eval(
        f"""void ({MAKE_BEAT.strip()})({json.dumps(str(target))}).then(
        value => window.__done = {{ value }}, error => window.__done = {{ error: String(error?.stack ?? error) }})"""
    )
    made = wait(lambda: ui.eval("window.__done"), 300, 0.5) or {}
    if "error" in made or not made:
        raise RuntimeError(f"beat üretilemedi: {made}")
    made = made["value"]
    size = (target / "büyük.bin").stat().st_size
    check("Büyük dosya parça parça eksiksiz yazılıyor", size == (17 << 20) + 3, size)
    (target / "büyük.bin").unlink()
    check("Beat videosu ve sözleşme yazılıyor", (target / "beat.mp4").stat().st_size > 100_000 and (target / "sözleşme.pdf").read_bytes().startswith(b"%PDF"), made["texts"]["title"])
    check("Gelişmiş ayarlarla beat videosu çıkıyor", (target / "beat-pro.mp4").stat().st_size > 200_000, (target / "beat-pro.mp4").stat().st_size)
    check("Bilinmeyen ada kayıt yazılamıyor", made["wrong"] == "red")
    click(ui, "Beat")
    wait(lambda: click(ui, "Beat seç"), 10, 0.2)
    until(ui, "document.querySelector('dialog input')", 5)
    ui.eval("document.querySelector('dialog input').click()")
    click(ui, "Ekle")
    time.sleep(3)
    grab("beat.png")
    stop(app)
    app, _ = launch()
    ui = studio()
    until(ui, f"{ROWS}.length > 0", 20)
    click(ui, "Beat")
    time.sleep(1.5)
    kept = ui.eval("document.querySelectorAll('.beat-row').length")
    check("Beatler kapanıp açılınca duruyor", kept == 1, kept)
    stop(app)


# Safiye Ayla, "Kâtibim"; türkü de kayıt da kamu malı.
SONG = "https://archive.org/download/KatibimuskudaraGiderIken-SafiyeAyla/KatibimUskudaraGiderIken-SafiyeAyla.mp3"
WORDS = """Üsküdar'a gider iken aldı da bir yağmur
Üsküdar'a gider iken aldı da bir yağmur
Kâtibimin setresi uzun eteği çamur
Kâtibimin setresi uzun eteği çamur"""
SECONDS = 42  # Yalnızca ilk iki dize: sınama bilgisayarında ekran kartı yok.


def plain(text):
    text = text.replace("gider iken", "giderken").replace("İ", "i").replace("I", "ı").lower().replace("â", "a").replace("'", "").replace("’", "")
    return "".join(letter if letter.isalnum() else " " for letter in text).split()


def word_errors(heard, truth):
    """Kelime hata oranı: yanlış, eksik ve fazla kelimeler / gerçek kelime sayısı."""
    row = list(range(len(heard) + 1))
    for i, word in enumerate(truth, 1):
        corner, row[0] = row[0], i
        for k, other in enumerate(heard, 1):
            corner, row[k] = row[k], min(corner + (word != other), row[k] + 1, row[k - 1] + 1)
    return row[-1] / len(truth)


def singing():
    """Saz eşliğinde tek ses: vokal ayırma, büyük model ve hizalama birlikte."""
    song = MUSIC / "mars.wav"
    request = urllib.request.Request(SONG, headers={"User-Agent": "Bounce-test (https://github.com/Kuzuw/bounce)"})
    whole, rate = soundfile.read(io.BytesIO(urllib.request.urlopen(request, timeout=60).read()))
    soundfile.write(song, whole[: SECONDS * rate], rate)
    app, _ = launch()
    ui = studio()
    until(ui, f"{ROWS}.length > 0", 20)
    # Hangi adım ne kadar sürüyor?
    ui.eval("""window.__steps = []; void __TAURI_INTERNALS__.invoke('plugin:event|listen', { event: 'lyrics-progress', target: { kind: 'Any' },
      handler: __TAURI_INTERNALS__.transformCallback(({ payload }) => __steps.push([Math.round(performance.now() / 1000), ...payload])) })""")
    result = {}
    for quality in ("hizli", "usta"):
        started = time.perf_counter()
        invoke_long(ui, "lyrics_download", id=quality)
        ready = time.perf_counter()
        found = invoke_long(ui, "lyrics_start", path=str(song), quality=quality, language="tr", text="")
        text = "\n".join(" ".join(word["text"] for word in line) for line in found["lines"])
        result[quality] = {
            "hata": round(word_errors(plain(text), plain(WORDS)), 3), "sn": round(time.perf_counter() - ready), "inme_sn": round(ready - started),
            "donanim": found["device"], "emin": round(sum(w["sure"] for line in found["lines"] for w in line) / max(1, sum(map(len, found["lines"]))), 2), "metin": text,
        }
        metrics["sarki_sozu"] = result
        metrics["adimlar"] = ui.eval("__steps.filter((one, i, all) => i === 0 || one[1] !== all[i - 1][1] || i === all.length - 1)")
        (OUT / "sarki-sozu.json").write_text(json.dumps(result, ensure_ascii=False, indent=1), "utf-8")
    placed = invoke_long(ui, "lyrics_start", path=str(song), quality="usta", language="tr", text=WORDS)
    kept = "\n".join(" ".join(word["text"] for word in line) for line in placed["lines"])
    (OUT / "mars-yerlesmis.json").write_text(json.dumps(placed, ensure_ascii=False, indent=1), "utf-8")
    starts = [word["start"] for line in placed["lines"] for word in line]
    folder = OUT.resolve() / "ayri"
    folder.mkdir(exist_ok=True)
    stems = invoke_long(ui, "stems_export", path=str(song), folder=str(folder))
    sizes = [Path(stems[key]).stat().st_size for key in ("vocal", "rest")]
    check("Vokal ve altyapı ayrı dosya oluyor", min(sizes) > 5_000_000 and len(list(folder.iterdir())) == 2, [stems, sizes])
    folder = OUT.resolve() / "dortlu"
    folder.mkdir(exist_ok=True)
    began = time.perf_counter()
    invoke_long(ui, "lyrics_download", id="parcalar")
    parts = invoke_long(ui, "parts_export", path=str(song), folder=str(folder))
    sounds = {key: soundfile.read(parts[key], always_2d=True)[0] for key in ("vocal", "drums", "bass", "melody")}
    whole = soundfile.read(song, always_2d=True)[0]
    same = all(sound.shape == whole.shape for sound in sounds.values())
    off = float(abs(sum(sounds.values()) - whole).max()) if same else None
    power = {key: round(float((sound**2).mean() ** 0.5), 4) for key, sound in sounds.items()}
    metrics["dort_parca"] = {"sapma": off, "guc": power, "donanim": parts["device"], "sn": round(time.perf_counter() - began)}
    check("Şarkı dört parçaya ayrılıyor, toplamı şarkının kendisi", same and off < 0.001 and power["vocal"] > 0.01, metrics["dort_parca"])
    metrics["buyuk_ayirici"] = big_splitter(song, Path(invoke(ui, "storage_get")["models"]["path"]))
    check("Büyük ayırıcı çalışıyor", metrics["buyuk_ayirici"].get("benzerlik", 0) > 0.7, metrics["buyuk_ayirici"])
    lines = result["usta"]["metin"].splitlines()
    check("Satırlar dizelerle aynı yerden bölünüyor", len(lines) == 4 and all(line.endswith("mur") for line in lines), lines)
    check("Türkçe şarkı doğru yazılıyor", result["usta"]["hata"] < 0.25, {k: v["hata"] for k, v in result.items()})
    check("Yapıştırılan Türkçe söz şarkıya oturuyor", kept == WORDS and starts == sorted(starts), [placed["fit"], kept[:200]])
    stop(app)


def big_splitter(song, models):
    """Ekran kartında kullanılan büyük model, burada işlemciyle ve kısa bir parçada; hafif modelin vokaliyle karşılaştırılır."""
    work = models / "sinama"
    work.mkdir(exist_ok=True)
    data, rate = soundfile.read(song)
    soundfile.write(work / "kisa.wav", data[-6 * rate :], rate)
    found = {}
    for name, model in (("buyuk", "mel_band_roformer_kim-0.2B-v1.0-F16.gguf"), ("hafif", "htdemucs-42M-v1.0-F16.gguf")):
        began = time.perf_counter()
        run = subprocess.run([EXE.parent / "motor/stems-split.exe", "--model", model, "--input", "sinama/kisa.wav", "--out", f"sinama/{name}", "--stems", "vocals", "--device", "cpu", "--threads", str(os.cpu_count())], cwd=models, capture_output=True, text=True, timeout=1500)
        found[f"{name}_sn"] = round(time.perf_counter() - began)
        if run.returncode:
            return {"hata": run.stderr[-600:]}
    a, b = (soundfile.read(work / name / "vocals.wav")[0].mean(axis=1) for name in ("buyuk", "hafif"))
    size = min(len(a), len(b))
    a, b = a[:size], b[:size]
    found["benzerlik"] = round(float((a * b).sum() / ((a * a).sum() * (b * b).sum()) ** 0.5), 3)
    shutil.rmtree(work)
    return found


def invoke_long(page, command, **arguments):
    """Uzun süren komut: sonucu sayfada saklar, aralıklarla sorar."""
    page.eval(
        f"""void __TAURI_INTERNALS__.invoke({command!r}, {json.dumps(arguments)}).then(
        value => window.__done = {{ value }}, error => window.__done = {{ error: String(error) }})"""
    )
    result = wait(lambda: page.eval("window.__done"), 2400, 0.5)
    page.eval("delete window.__done")
    if not result or "error" in result:
        raise RuntimeError(f"{command}: {result}")
    return result.get("value")


def windows(pid):
    """Sürecin bütün pencereleri."""
    user = ctypes.WinDLL("user32")
    found = []
    kind = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

    def each(window, _):
        owner = ctypes.c_uint32()
        user.GetWindowThreadProcessId(ctypes.c_void_p(window), ctypes.byref(owner))
        if owner.value == pid:
            found.append(window)
        return True

    user.EnumWindows(kind(each), None)
    return found


def rect(window):
    box = (ctypes.c_long * 4)()
    ctypes.WinDLL("user32").GetWindowRect(ctypes.c_void_p(window), box)
    return list(box)


def crafts():
    """Üç program iner; kendi pencereleri sayfaya oturur, dosya alır, tuşları dinler, kapanır."""
    user = ctypes.WinDLL("user32")
    user.GetForegroundWindow.restype = ctypes.c_void_p

    def holder():
        """Klavyenin o an kimde olduğu."""
        pid = ctypes.c_uint32()
        user.GetWindowThreadProcessId(ctypes.c_void_p(user.GetForegroundWindow()), ctypes.byref(pid))
        return psutil.Process(pid.value).name() if pid.value else ""

    app, _ = launch()
    ui = studio()
    until(ui, f"{ROWS}.length > 0", 20)
    picture = MUSIC / "deneme kapağı.png"
    made = ui.eval("(async () => { const c = new OffscreenCanvas(600, 600); const g = c.getContext('2d'); g.fillStyle = '#d4f53c'; g.fillRect(0, 0, 600, 600); return [...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())]; })()")
    picture.write_bytes(bytes(made))
    button = lambda text: f"[...document.querySelectorAll('#view button')].find(b => b.innerText === {text!r})"
    for id, name in (("photocraft", "Fotoğraf"), ("lightcraft", "Renk"), ("effectcraft", "Efekt")):
        alive = lambda: [one for one in psutil.process_iter(["name"]) if one.info["name"] == f"{id}.exe"]
        state = lambda: invoke(ui, "guest_state", id=id)
        began = time.time()
        invoke_long(ui, "craft_download", id=id, name=name)
        metrics[f"{id}_inme_sn"] = round(time.time() - began)
        more(ui)
        click(ui, name)
        until(ui, f"Boolean({button('Aç')})", 20)
        began = time.time()
        ui.eval(f"{button('Aç')}.click()")
        inside = wait(lambda: state() == "icinde", 90, 0.25)
        metrics[f"{id}_acilma_sn"] = round(time.time() - began, 1)
        time.sleep(8)
        grab(f"{id}.png")
        running = alive()
        seen = [one for run in running for one in windows(run.pid) if user.IsWindowVisible(ctypes.c_void_p(one))]
        spot = ui.eval("(() => { const r = document.querySelector('.guest-spot')?.getBoundingClientRect(); return r ? [r.width, r.height].map(Math.round) : [0, 0]; })()")
        sizes = [[right - left, bottom - top] for left, top, right, bottom in map(rect, seen)]
        fits = any(abs(size[0] - spot[0]) <= 2 and abs(size[1] - spot[1]) <= 2 for size in sizes)
        check(f"{name} iniyor ve penceresi sayfaya oturuyor", inside and fits, [state(), spot, sizes])
        if not running:
            continue
        metrics[f"{id}_bellek_mb"] = round(sum(one.memory_info().rss for one in running) / 1e6)
        said = ui.eval(f"__TAURI_INTERNALS__.invoke('craft_open', {json.dumps({'id': id, 'paths': [str(picture)]})}).then(() => 'gitti', String)")
        time.sleep(8)
        grab(f"{id}-dosya.png")
        check(f"{name} açıkken dosya", said == "gitti" if id == "photocraft" else "üstüne bırak" in said, said)
        check(f"{name} tek pencere kalıyor", len(alive()) == len(running) and state() == "icinde", [len(alive()), state()])
        # Ctrl+N gerçek klavyeden: odak programa geçmiş olmalı; sonucu resimde.
        for key, up in ((0x11, 0), (0x4E, 0), (0x4E, 2), (0x11, 2)):
            user.keybd_event(key, 0, up, 0)
            time.sleep(0.05)
        owner = holder()
        time.sleep(2)
        grab(f"{id}-tus.png")
        check(f"{name} klavyeyi alıyor", owner == f"{id}.exe", owner)
        invoke(ui, "guest_close", id=id)
        gone = wait(lambda: state() == "yok", 20, 0.5)
        grab(f"{id}-kapan.png")
        check(f"{name} kapanıyor", gone, state(), required=False)
        end = lambda: ([one.kill() for one in alive()], wait(lambda: state() == "yok", 10, 0.1))
        end()
        # Odak bir yarışa bağlı olmasın: birkaç kez daha açılır, her seferinde tuşlar programın olmalı.
        owners = []
        for _ in range(4):
            until(ui, f"Boolean({button('Aç')})", 20)
            ui.eval(f"{button('Aç')}.click()")
            # Klavye sırayla kimlere geçti; kalırsa nedeni buradan okunur.
            path, began, docked = [], time.time(), None
            while time.time() - (docked or began) < (4 if docked else 60):
                if not docked and state() == "icinde":
                    docked = time.time()
                    path.append("icinde")
                if (now := holder()) not in path[-1:]:
                    path.append(now)
                time.sleep(0.03)
            owners.append(path)
            invoke(ui, "guest_close", id=id)
            wait(lambda: state() == "yok", 5, 0.1)
            end()
        check(f"{name} her açılışta klavyeyi alıyor", all(path[-1] == f"{id}.exe" for path in owners), owners)
    stop(app)


def native():
    """LYNX SHARE iner; kendi penceresi sayfanın içine oturur, sayfayla gelir gider, Bounce çökse de yaşar."""
    user = ctypes.WinDLL("user32")
    user.GetWindowLongW.restype = ctypes.c_uint32

    def lynx():
        return [one for one in psutil.process_iter(["name"]) if one.info["name"] == "LYNX.exe"]

    seen = lambda window: bool(user.IsWindowVisible(ctypes.c_void_p(window)))
    framed = lambda window: bool(user.GetWindowLongW(ctypes.c_void_p(window), -16) & 0x00040000)
    state = lambda: invoke(ui, "guest_state", id="lynx")
    app, _ = launch()
    ui = studio()
    until(ui, f"{ROWS}.length > 0", 20)
    began = time.time()
    invoke_long(ui, "lynx_download")
    metrics["lynx_inme_sn"] = round(time.time() - began)
    more(ui)
    click(ui, "GR8 Studio")
    until(ui, "[...document.querySelectorAll('#view button')].some(b => b.innerText === 'Aç')", 20)
    grab("lynx-sayfa.png")
    ui.eval("[...document.querySelectorAll('#view button')].find(b => b.innerText === 'Aç').click()")
    inside = wait(lambda: state() == "icinde", 120, 0.5)
    time.sleep(6)
    grab("lynx-icinde.png")
    # LYNX eklentileri ayrı, penceresiz bir LYNX.exe ile tarar; asıl program penceresi olandır.
    area = lambda one: (rect(one)[2] - rect(one)[0]) * (rect(one)[3] - rect(one)[1])
    shown = lambda: {one.pid: [window for window in windows(one.pid) if seen(window)] for one in lynx()}
    wide = lambda: {pid: max(found, key=area) for pid, found in shown().items() if found}
    pid, main = max(wide().items(), key=lambda one: area(one[1]))
    process = psutil.Process(pid)
    spot = ui.eval("(() => { const r = document.querySelector('.guest-spot').getBoundingClientRect(); return [r.width, r.height].map(Math.round); })()")
    size = rect(main)
    fits = abs(size[2] - size[0] - spot[0]) <= 2 and abs(size[3] - size[1] - spot[1]) <= 2
    check("LYNX SHARE iniyor ve penceresi sayfaya oturuyor", inside and fits and not framed(main), [inside, spot, size])
    home = Path(process.exe()).parent
    refused = ui.eval("__TAURI_INTERNALS__.invoke('lynx_remove').then(() => 'silindi', String)")
    check("Açıkken silinmiyor", "açık" in refused and (home / "LYNX.exe").is_file(), refused)
    invoke(ui, "lynx_open", path=str(home / "Demo.lynx"))
    time.sleep(8)
    grab("lynx-proje.png")
    check("Proje açık olan pencereye gidiyor", list(wide()) == [pid] and state() == "icinde", [pid, wide()])
    click(ui, "Kütüphane")
    gone = wait(lambda: not seen(main), 10)
    grab("lynx-gizli.png")
    click(ui, "GR8 Studio")
    back = wait(lambda: seen(main), 10)
    check("Sayfayla birlikte gelip gidiyor", gone and back and process.is_running(), [gone, back])
    invoke(ui, "guest_inside", id="lynx", inside=False)
    apart = wait(lambda: seen(main) and framed(main), 10)
    time.sleep(1)
    grab("lynx-ayri.png")
    invoke(ui, "guest_inside", id="lynx", inside=True)
    again = wait(lambda: seen(main) and not framed(main), 10)
    time.sleep(1)
    grab("lynx-geri.png")
    check("Ayrı pencereye çıkıp geri geliyor", apart and again and rect(main) == size, [apart, again, rect(main)])
    click(ui, "Kütüphane")
    wait(lambda: not seen(main), 10)
    app.kill()
    app.wait()
    time.sleep(3)
    alive = process.is_running()
    app, _ = launch()
    ui = studio()
    saved = wait(lambda: seen(main) and framed(main), 20)
    grab("lynx-cokme-sonrasi.png")
    check("Bounce çökünce LYNX yaşıyor ve geri görünüyor", alive and saved, [alive, saved])
    for one in lynx():
        one.kill()
    time.sleep(2)
    (home / "Backgrounds").mkdir(exist_ok=True)
    (home / "Backgrounds/benim.png").write_bytes(b"x")
    invoke_long(ui, "lynx_remove")
    left = [str(one.relative_to(home)) for one in home.rglob("*") if one.is_file()]
    check("Siliniyor, kullanıcının resimleri kalıyor", [Path(one).name for one in left] == ["benim.png"], left)
    stop(app)


def packages():
    """Başka diske taşıma, söz motoru denemesi ve montaj masası."""
    app, _ = launch()
    ui = studio()
    until(ui, f"{ROWS}.length > 0", 20)
    if ONLY:
        invoke_long(ui, "lyrics_download", id="hizli")
    before = invoke(ui, "storage_get")
    drives = {drive["name"]: drive["free_mb"] for drive in before["drives"]}
    check("Diskler ve boş yer görünüyor", drives and all(drives.values()) and before["models"]["free_mb"], drives)
    refused = ui.eval("__TAURI_INTERNALS__.invoke('storage_set', { kind: 'models', path: 'C:\\\\Yok\\\\con' }).then(() => 'kabul', String)")
    place = Path("D:/bounce deneme şarkı") if Path("D:/").is_dir() else MUSIC / "diger"
    place.mkdir(exist_ok=True)
    invoke_long(ui, "storage_set", kind="models", path=str(place))
    after = invoke(ui, "storage_get")
    moved = sorted(path.name for path in Path(after["models"]["path"]).iterdir())
    small = next(one for one in invoke(ui, "lyrics_status") if one["id"] == "hizli")
    left = list((Path(os.environ["LOCALAPPDATA"]) / "io.github.kuzuw.bounce/models").glob("*.bin"))
    check("Söz modelleri başka klasöre taşınıyor", "ggml-small-q5_1.bin" in moved and small["missing_mb"] == 0 and not left, [moved, refused, [str(one) for one in left]])
    found = invoke_long(ui, "engine_check")
    metrics["motor_denemesi"] = found
    # Bu bilgisayarda ekran kartı yok; onu söylemesi doğru.
    trouble = [one for one in found["problems"] if "ekran kart" not in one]
    check("Söz motoru denemesi çalışıyor", found["ear"] and not trouble, found)

    began = time.time()
    invoke_long(ui, "montage_download")
    metrics["montaj_inme_sn"] = round(time.time() - began)
    check("Montaj masası iniyor ve açılıyor", invoke(ui, "montage_status")["ready"], sorted(path.name for path in Path(after["models"]["path"]).iterdir()))

    # Coffee Run paketi önceki adımda indi; ondan bir short kurulup masaya gönderilir.
    ui.eval("localStorage.setItem('shorts2', JSON.stringify({ kesim: 1, options: { text: 'Yolu gözlemekten\\nyandı bu lamba', captions: ['satir'], count: 1, seconds: 10 } }))")
    ui.eval("location.reload()")
    time.sleep(3)
    ui.eval("document.getElementById('studio').click()")
    until(ui, f"{ROWS}.length > 0", 20)
    click(ui, "Shorts")
    until(ui, "[...document.querySelectorAll('button')].some(b => b.innerText === 'Videoları üret' && !b.disabled)", 30)
    if not ui.eval("Boolean(document.querySelector('.pack'))"):
        click(ui, "Videoları üret")
        tile = "[...document.querySelectorAll('.tile')].find(t => t.innerText.includes('Coffee Run'))"
        until(ui, f"{tile}?.innerText.includes('MB')", 30)
        ui.eval(f"{tile}.querySelector('.face').click()")
        time.sleep(1)
        wait(lambda: ui.eval(f"!{tile}.classList.contains('busy')"), 300, 0.5)
    click(ui, "Videoları üret")
    if not until(ui, "Boolean(document.querySelector('.wall figure button'))", 90):
        raise RuntimeError("short üretilmedi")
    ui.eval("document.querySelector('.wall figure button').click()")
    until(ui, "[...document.querySelectorAll('button')].some(b => b.innerText.trim() === 'Diğer işlemler')", 60)
    ui.eval("window.__said = []; new MutationObserver(() => __said.push(document.getElementById('toasts').innerText)).observe(document.getElementById('toasts'), { childList: true })")
    began = time.time()
    click(ui, "Diğer işlemler")
    click(ui, "Montaja gönder")
    said = wait(lambda: next((text for text in ui.eval("__said") if "masada" in text), None), 240, 0.5)
    metrics["montaja_gonderme_sn"] = round(time.time() - began, 1)
    time.sleep(3)
    grab("montaj.png")
    check("Short montaj masasına diziliyor", said and "söz satırı" in said and "yerleri boş" not in said, [said, ui.eval("__said"), metrics["montaja_gonderme_sn"]])
    click(ui, "Kaydet")
    folder = Path.home() / "Videos/Bounce Montajları"
    saved = wait(lambda: next(iter(folder.glob("*.fcproj")), None), 60, 0.5)
    text = saved.read_text("utf-8") if saved else ""
    check("Proje gerçek dosya yollarıyla kaydediliyor", saved and "/files/" not in text and ":\\\\" in text, saved)
    began = time.time()
    click(ui, "Videoyu çıkar")
    wait(lambda: any("Video hazır" in text or "çıkarılamadı" in text for text in ui.eval("__said")), 1500, 1)
    metrics["montaj_cikarma_sn"] = round(time.time() - began)
    videos = list(folder.glob("*.mp4"))
    seconds = ui.eval(
        f"""(async () => {{ const {{ openVideo }} = await import('/js/shorts/footage.js'); const [file] = await __TAURI_INTERNALS__.invoke('media_allow', {{ paths: [{json.dumps(str(videos[0]))}] }}); const video = await openVideo(file.path); return [video.duration, video.videoWidth, video.videoHeight]; }})()"""
    ) if videos else None
    check("Montajdan bitmiş video çıkıyor", seconds and abs(seconds[0] - 10.3) < 0.4 and seconds[1:] == [1080, 1920], [seconds, [round(v.stat().st_size / 1e6, 1) for v in videos], ui.eval("__said")[-2:], metrics["montaj_cikarma_sn"]])
    for one in videos[:1]:
        shutil.copy(one, OUT / "montaj.mp4")
    click(ui, "Ayarlar")
    click(ui, "Paketler ve depolama")
    time.sleep(2)
    grab("depolama.png")
    click(ui, "Görünüm")
    time.sleep(1)
    grab("gorunum.png")
    stop(app)


MUSIC_HOME = Path.home() / "Music/Bounce Fikirleri"


def id3(data):
    """MP3'ün başındaki etiketler: {ad: içerik}."""
    assert data[:4] == b"ID3\x03", data[:10]
    size = sum((byte & 0x7F) << shift for byte, shift in zip(data[6:10], (21, 14, 7, 0)))
    at, found = 10, {}
    while at < size and data[at]:
        length = int.from_bytes(data[at + 4 : at + 8], "big")
        found[data[at : at + 4].decode()] = data[at + 10 : at + 10 + length]
        at += 10 + length
    return found


def written(frame):
    return frame[1:].decode("utf-16" if frame[0] else "latin-1")


def outputs():
    """Kapaklı MP3, WAV ve fikir defteri."""
    app, _ = launch()
    ui = studio()
    until(ui, f"{ROWS}.length > 0 && !{ROWS}.join().includes('Ölçülüyor')", 40)
    folder = MUSIC / "çıkış ş"
    folder.mkdir(exist_ok=True)
    path = str(MUSIC / "gece_v1.wav")
    cover = ui.eval("(async () => { const { setCover, coverOf } = await import('/js/covers.js'); const c = new OffscreenCanvas(300, 200); const g = c.getContext('2d'); g.fillStyle = 'red'; g.fillRect(0, 0, 300, 200); const track = { path: " + json.dumps(path) + " }; await setCover(track, await c.convertToBlob()); return (await coverOf(track)).length; })()")
    tags = {"title": "Işık sönünce", "artist": "Kuzu", "genre": "Türkçe Rap", "year": "2026", "bpm": 139.6, "key": "Fm", "lines": [[1200, "ilk satır"], [3000, "ikinci"]]}
    image = ui.eval("import('/js/covers.js').then(m => m.coverOf({ path: " + json.dumps(path) + ", cover: true }))")
    clips = [{"start": 0.5, "end": 12.5, "gain_db": 0, "fade_in": 0, "fade_out": 0}]
    made = {}
    for kind in ("320", "v0", "wav16"):
        began = time.perf_counter()
        made[kind] = Path(invoke_long(ui, "track_export", path=path, clips=clips, format=kind, name="Kuzu - Işık sönünce", tags=tags, cover=image, folder=str(folder)))
        metrics[f"cikti_{kind}_sn"] = round(time.perf_counter() - began, 2)
    data = made["320"].read_bytes()
    found = id3(data)
    texts = {name: written(found[name]) for name in ("TIT2", "TPE1", "TCON", "TBPM", "TKEY")}
    check("MP3 etiketleri ve kapağı içinde", texts == {"TIT2": "Işık sönünce", "TPE1": "Kuzu", "TCON": "Türkçe Rap", "TBPM": "140", "TKEY": "Fm"} and b"\xff\xd8" in found["APIC"][:20] and {"USLT", "SYLT"} <= set(found) and cover > 500, [texts, sorted(found)])
    heard, rate = soundfile.read(made["320"])
    truth, _ = soundfile.read(made["wav16"])
    size = min(len(heard), len(truth))
    a, b = heard[:size, 0], truth[:size, 0]
    same = float((a * b).sum() / ((a * a).sum() * (b * b).sum()) ** 0.5)
    check("MP3 şarkıyla birebir aynı uzunlukta ve temiz", abs(len(heard) - len(truth)) < 1200 and same > 0.999 and rate == 44100, [len(heard) - len(truth), round(same, 5), {k: p.stat().st_size for k, p in made.items()}])

    # Fikir defteri: deneme mikrofonuyla kayıt
    click(ui, "Fikirler")
    until(ui, "document.querySelector('.record')", 10)
    click(ui, "Kaydet")
    until(ui, "document.querySelector('.recording:not([hidden]) .clock')?.innerText > '0:02'", 15)
    grab("fikir-kayit.png")
    click(ui, "Kaydı bitir")
    until(ui, "document.querySelectorAll('.idea-row').length > 0", 15)
    kept = wait(lambda: (invoke(ui, "data_load", name="ideas") or {}).get("list"), 10, 0.3)
    takes = list(MUSIC_HOME.glob("*.wav"))
    seconds = soundfile.info(takes[0]).duration if takes else 0
    check("Sesli fikir kaydediliyor", kept and seconds > 1.5, [seconds, [take.name for take in takes]])
    # Mırıldanma: Fa La♭ Do Do Si♭
    rate, tune = 44_100, [53, 56, 60, 60, 58]
    hum, phase = [], 0.0
    for note in tune:
        for i in range(int(rate * 0.4)):
            t = i / rate
            phase += 440 * 2 ** ((note - 69 + 0.2 + 0.1 * math.sin(35 * t)) / 12) / rate
            hum.append(0.4 * min(1, t / 0.03, (0.4 - t) / 0.05) * sum(math.sin(2 * math.pi * phase * h) / h for h in (1, 2, 3)))
    take = MUSIC_HOME / "mırıltı.wav"
    soundfile.write(take, hum, rate, subtype="PCM_24")
    melody = invoke(ui, "idea_midi", path=str(take), bpm=140, grid=0.25)
    midi = Path(melody["file"])
    check("Mırıldanma MIDI oluyor", [note["pitch"] for note in melody["notes"]] == tune and midi.read_bytes()[:4] == b"MThd", melody["notes"])
    invoke(ui, "idea_remove", path=str(take))
    outside = ui.eval(f"__TAURI_INTERNALS__.invoke('idea_remove', {{ path: {json.dumps(path)} }}).then(() => 'sildi', () => 'red')")
    check("Silinen fikir gidiyor, başka dosyaya dokunulmuyor", not take.exists() and not midi.exists() and outside == "red" and Path(path).exists(), outside)
    time.sleep(1)
    grab("fikirler.png")
    # Bounce tepsideyken kısayol: pencere gelir, kayıt başlar; ikinci basış bitirir.
    close_to_tray(app.pid)
    before = len(list(MUSIC_HOME.glob("*.wav")))
    press("ctrl", "alt", "F")
    began = wait(lambda: visible(app.pid), 5) and until(ui, "document.querySelector('.recording:not([hidden]) .clock')?.innerText > '0:01'", 15)
    press("ctrl", "alt", "F")
    kept = wait(lambda: len(list(MUSIC_HOME.glob("*.wav"))) == before + 1, 10, 0.2)
    check("Tepsideyken kısayolla fikir kaydediliyor", began and kept, [bool(began), before, len(list(MUSIC_HOME.glob("*.wav")))])
    more(ui)
    click(ui, "Araçlar")
    time.sleep(1)
    grab("araclar.png")

    # Sorun raporu: bilgisayarı tanır, son olanları yazar, kullanıcı adını içermez.
    user = Path.home().name
    invoke(ui, "diary_note", lines=[f"deneme satırı {Path.home()}\\Music"])
    facts = invoke(ui, "diary_facts")
    check("Sorun raporu toplanıyor", all(word in facts["computer"] for word in ("Windows:", "RAM:", "GPU:", "C: free")) and "deneme satırı ~" in facts["diary"] and "sayfa library" in facts["diary"] and facts["webview"], facts)
    check("Raporda Windows kullanıcı adı yok", user not in facts["diary"] and user not in facts["computer"] + facts["engine"], facts["diary"][-400:])
    click(ui, "Sorun bildir")
    time.sleep(4)
    grab("sorun-bildir.png")
    stop(app)


def authorize(ui, command, **arguments):
    """Girişi başlatır; tarayıcı sayfayı açmazsa aynı adrese sınama gider."""
    ui.eval(f"""void __TAURI_INTERNALS__.invoke({command!r}, {json.dumps(arguments)}).then(value => window.__done = {{ value }}, error => window.__done = {{ error: String(error) }})""")
    result = wait(lambda: ui.eval("window.__done"), 25, 0.3)
    by = "tarayıcı"
    if not result:
        by = "sınama"
        for process in psutil.process_iter(["cmdline"]):
            url = next((part for part in process.info["cmdline"] or [] if "code_challenge" in part), None)
            if url:
                urllib.request.urlopen(url, timeout=10).read()
                break
        result = wait(lambda: ui.eval("window.__done"), 20, 0.3)
    ui.eval("delete window.__done")
    return result or {"error": "cevap yok"}, by


def accounts():
    """SoundCloud ve YouTube, bu bilgisayardaki sahte sitelerle."""
    sites = Sites()
    app, _ = launch(BOUNCE_DENEME_KAPISI=str(sites.port))
    ui = studio()
    until(ui, f"{ROWS}.length > 0", 20)
    result, by = authorize(ui, "sc_connect", client="kimlik", secret="gizli&=+%")
    check("SoundCloud hesabı bağlanıyor", (result.get("value") or {}).get("name") == "Kuzu Şarkı", [result, by, sites.seen[-6:]])
    show(app.pid)
    time.sleep(1)
    more(ui)
    click(ui, "SoundCloud Pro")
    until(ui, "document.querySelectorAll('.stream .song').length > 0", 15)
    ui.eval("document.querySelector('.stream .song .song-tile').click()")
    played = until(ui, "/0:0[2-9]/.test(document.querySelector('#player .clock').innerText)", 20)
    grab("soundcloud-kendi.png")
    check("SoundCloud şarkısı Bounce’ta çalıyor", played, ui.eval("document.querySelector('#player').innerText + ' ' + document.querySelector('#toasts').innerText"))
    click(ui, "Şarkılarım")
    renewed = until(ui, "document.querySelector('.stats')?.innerText.includes('1.234')", 15)
    check("Süresi dolan giriş kendiliğinden yenileniyor", renewed and "yenile-2" == sites.refresh.get("sc"), [sites.refresh, ui.eval("document.querySelector('.stream-body').innerText.slice(0, 200)")])
    path = MUSIC / "gece_v1.wav"
    sent = invoke_long(ui, "sc_upload", path=str(path), fields=[["title", "Gece “yolu” şarkısı; @1"], ["sharing", "private"], ["olmayan", "x"]], cover=None)
    form = sites.upload or b""
    check("Şarkı SoundCloud’a eksiksiz gidiyor", path.read_bytes() in form and "Gece “yolu” şarkısı; @1".encode() in form and b"olmayan" not in form and sent["permalink_url"].endswith("yeni"), [len(form), form[:300]])
    vault = (DATA / "hesaplar.bin").read_bytes()
    check("Giriş anahtarları şifreli duruyor", b"yenile" not in vault and b"kimlik" not in vault and len(vault) > 100, len(vault))
    outside = ui.eval("Promise.all([['sc_bytes', { url: 'https://example.com/', range: null }], ['page_open', { url: 'https://example.com/' }], ['sc_call', { method: 'GET', path: '/../x', query: [], body: null, next: null }]].map(([c, a]) => __TAURI_INTERNALS__.invoke(c, a).then(() => 'geçti', () => 'red')))")
    check("Arayüz başka adrese istek yapamıyor", outside == ["red"] * 3, outside)

    result, by = authorize(ui, "yt_connect", client="kimlik", secret="gizli&=+%")
    check("YouTube kanalı bağlanıyor", (result.get("value") or [{}])[0].get("name") == "Kuzu Beats", [result, by])
    video = MUSIC / "vidéo ş.mp4"
    video.write_bytes(os.urandom(9 << 20))
    began = time.perf_counter()
    sent = invoke_long(ui, "yt_upload", channel="UCdeneme", path=str(video), video={"title": "Gece \"type\" beat", "description": "satır\nşiir", "tags": ["drill", "türkçe rap"], "privacy": "public", "publish_at": None}, cover="data:image/jpeg;base64,/9j/4AAQ")
    metrics["youtube_yukleme_sn"] = round(time.perf_counter() - began, 1)
    check("Kopan YouTube yüklemesi kaldığı yerden sürüyor", sites.video == video.read_bytes() and sites.cuts == 0, [len(sites.video), sites.seen[-6:]])
    check("Video bilgileri doğru, kilit anlaşılıyor", sites.about["snippet"]["description"] == "satır\nşiir" and sites.about["snippet"]["title"] == 'Gece "type" beat' and sent["privacy"] == "private" and sites.thumbnail > 0, [sent, sites.about])
    check("Sahte siteler kural dışı bir şey görmedi", not sites.problems, sites.problems)
    invoke(ui, "sc_disconnect")
    check("Hesap bağlantısı kesiliyor", not invoke(ui, "sc_me")["connected"])
    stop(app)


def raw_targets():
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=3) as reply:
        return json.load(reply)


def skins():
    """scam uzantısı, SoundCloud skini ve Spotify'ın korumalı sesi."""
    app, _ = launch()
    ui = studio()
    time.sleep(2)
    names = sorted((one["name"], one["on"]) for one in invoke(ui, "extensions_list"))
    check("Kalkan ve scam uzantıları hazır geliyor", names == [("Bounce Kalkan", True), ("scam", True)], names)
    css = "body { --surface-color: #120d1f !important; background: rgb(18, 13, 31) !important; }"
    invoke(ui, "data_save", name="skins", value={"hosts": {"soundcloud.com": {"at": 5, "css": css}}, "mine": {}})
    ui.eval("location.reload()")
    time.sleep(3)
    ui.eval(f"{TABS}.then(t => void t.open('https://soundcloud.com/discover'))")
    page = connect("soundcloud.com")
    until(page, "document.readyState === 'complete'", 30)
    time.sleep(4)
    ground = page.eval("getComputedStyle(document.body).backgroundColor")
    check("Skin sayfa açılırken giyiliyor", ground == "rgb(18, 13, 31)", ground, required=False)
    # Uzantı ilk açılışta kurulur, sayfa yenilenince içinde çalışır.
    accounts = page.eval("localStorage.getItem('sc-accounts')")
    if accounts is None:
        page.eval("location.reload()")
        time.sleep(8)
        page = connect("soundcloud.com")
        accounts = wait(lambda: page.eval("localStorage.getItem('sc-accounts')"), 20, 0.5)
    # Uzantının arka planı işi bitince uyur; sayfa yenilenince uyanır.
    find = lambda: next((one for one in raw_targets() if one["type"] == "service_worker" and "background.js" in one["url"]), None)
    worker = find()
    if not worker:
        page.eval("location.reload()")
        worker = wait(find, 8, 0.2)
        page = connect("soundcloud.com")
    cookie = None
    if worker:
        cookie = Page(worker).eval("""(async () => { await chrome.cookies.set({ url: 'https://soundcloud.com/', name: 'bounce_deneme', value: 'var', secure: true });
          const kept = await chrome.cookies.get({ url: 'https://soundcloud.com/', name: 'bounce_deneme' }); await chrome.cookies.remove({ url: 'https://soundcloud.com/', name: 'bounce_deneme' }); return kept?.value; })()""")
    # Arka planı yalnızca hesap değiştirirken uyanır; uyanıksa çerez yetkisi de denenmiş olur.
    check("scam SoundCloud'da çalışıyor", accounts is not None and (cookie == "var" or not worker), [accounts, bool(worker), cookie, [t["type"] + " " + t["url"][:80] for t in raw_targets()]], required=False)
    # Bounce'un kendi yazı tipi, sitenin güvenlik kuralına rağmen sayfada açılır; büyütme de uygulanır.
    ratio = page.eval("devicePixelRatio")
    skin = {"at": round(time.time() * 1000), "css": "body { background: rgb(1, 2, 3) !important; }", "fonts": ["Bebas Neue", "Georgia"], "zoom": 125}
    invoke(ui, "data_save", name="skins", value={"hosts": {"soundcloud.com": {**skin, "skin": {"on": True}}}, "mine": {}})
    mine = ui.eval(f"{TABS}.then(t => t.tabs.active)")
    invoke(ui, "tab_style", id=mine, skin=skin)
    time.sleep(1)
    opened = "[...document.fonts].filter(f => f.family.includes('Bounce') && f.status === 'loaded').map(f => f.family.replace(/[^A-Za-z ]/g, '')).join()"
    first, bigger = page.eval(opened), round(page.eval("devicePixelRatio") / ratio, 2)
    page.eval("void location.reload()")
    time.sleep(8)
    again, kept = page.eval(opened), page.eval("getComputedStyle(document.body).backgroundColor")
    check("Sitede Bounce yazı tipi ve büyütme", first == "Bounce Bebas Neue" and bigger == 1.25, [first, bigger], required=False)
    check("Sayfa yenilenince skin ve yazı kalıyor", again == "Bounce Bebas Neue" and kept == "rgb(1, 2, 3)", [again, kept], required=False)
    now = page.eval("getComputedStyle(document.body).backgroundColor")
    check("Skin değişince sayfa hemen değişiyor", now == "rgb(1, 2, 3)", now, required=False)
    # Menü, sitenin üstünde duran ayrı bir kutudadır.
    click(ui, "Menü")
    box = connect("pop.html")
    until(box, "document.querySelectorAll('.row').length > 8", 10)
    time.sleep(0.5)
    grab("tarayici-menu.png")
    box.eval("[...document.querySelectorAll('.row')].find(r => r.innerText.includes('Bu sitenin görünümü')).click()")
    opened = until(ui, "Boolean(document.querySelector('.skin-panel'))", 10)
    time.sleep(1.5)
    grab("skin.png")
    check("Menü sitenin üstünde açılıyor, görünüm paneli geliyor", opened)
    ask = "navigator.requestMediaKeySystemAccess({0}, [{{ initDataTypes: ['cenc'], audioCapabilities: [{{ contentType: 'audio/mp4;codecs=\"mp4a.40.2\"' }}] }}]).then(() => 'var', String)"
    metrics["korumali_ses"] = {name: page.eval(ask.format(json.dumps(key))) for name, key in (("widevine", "com.widevine.alpha"), ("playready", "com.microsoft.playready"))}
    invoke(ui, "ui_zoom", scale=1.2)
    time.sleep(1)
    grab("buyuk.png")
    invoke(ui, "ui_zoom", scale=1)
    invoke(ui, "extension_set", id="scam", on=None)
    left = [one["name"] for one in invoke(ui, "extensions_list")]
    check("Uzantı kaldırılabiliyor", left == ["Bounce Kalkan"], left)
    invoke(ui, "data_save", name="skins", value={"hosts": {}, "mine": {}})
    ui.eval(f"{TABS}.then(t => void t.close({json.dumps(mine)}))")
    stop(app)


def session():
    app, _ = launch()
    pid = app.pid
    hwnd = wait(lambda: visible(pid), 30)
    ui = studio()
    time.sleep(6)
    metrics["yalniz_arayuz"] = usage(pid)

    # Site sekmesi
    ui.eval(f"{TABS}.then(t => void (window.__tab = t.open({json.dumps(TEST_PAGE)}).id))")
    page = connect("example.com")
    until(page, "location.host === 'example.com' && document.readyState === 'complete' && document.body.innerText.length > 50")
    time.sleep(1)
    page.eval(BUSY)
    until(page, "window.__frames > 5")
    grab("site.png")
    refused = page.eval(
        """(async () => { const t = window.__TAURI_INTERNALS__; if (!t) return 'köprü yok';
        const ask = c => Promise.race([t.invoke(c, {}).then(() => 'İZİN VERİLDİ', e => 'red'),
          new Promise(r => setTimeout(() => r('cevap yok'), 2000))]);
        return (await Promise.all(['settings_get', 'tracks_list', 'folder_add', 'plugin:autostart|enable'].map(ask))).join(); })()"""
    )
    check("Site uygulama yetkilerine erişemiyor", "İZİN" not in refused, refused)
    page.eval("void (location.href = 'http://tauri.localhost/index.html')")
    time.sleep(1.5)
    stayed = page.eval("location.host + ' ' + typeof window.__frames")
    check("Site uygulamanın kendi sayfasına geçemiyor", stayed == "example.com number", stayed)

    # Sekme arkadayken: müzik sürer, çizim durur
    page.eval(TONE)
    ui.eval("document.getElementById('studio').click()")
    time.sleep(2)
    frames, first = page.eval("__frames"), page.eval("__a.currentTime")
    time.sleep(5)
    drawn, moved = page.eval("__frames") - frames, page.eval("__a.currentTime") - first
    check("Arkadaki sekme çizmiyor ama müziği sürüyor", drawn <= 3 and 4 < moved < 6.5, f"{drawn} kare, {moved:.1f} sn")
    grab("site-arkada.png")

    # Tepsi
    check("Kapatınca tepsiye iniyor", close_to_tray(pid) and app.poll() is None)
    first = page.eval("__a.currentTime")
    time.sleep(5)
    moved = page.eval("__a.currentTime") - first
    check("Tepside müzik devam ediyor", 4 < moved < 6.5, f"5 saniyede {moved:.1f} sn")
    press("play")
    check("Medya tuşu tepsideyken duraklatıyor", wait(lambda: page.eval("__a.paused"), 4, 0.1))
    press("play")
    check("Medya tuşu devam ettiriyor", wait(lambda: not page.eval("__a.paused"), 4, 0.1))
    press("next")
    check("İleri tuşu siteye ulaşıyor", wait(lambda: page.eval("__next"), 4, 0.1))
    page.eval("__a.pause()")
    time.sleep(20)
    metrics["tepside"] = usage(pid)

    times = []
    for _ in range(5):
        started = time.perf_counter()
        press("ctrl", "alt", "B")
        shown = wait(lambda: visible(pid), 5, 0.001)
        times.append(round((time.perf_counter() - started) * 1000) if shown else None)
        time.sleep(1.5)
        close_to_tray(pid)
        time.sleep(1)
    metrics["tepsiden_ms"] = times
    check("Ctrl+Alt+B 0,2 saniyede geri getiriyor", all(t is not None and t < 200 for t in times), times)
    show(pid)
    ui.eval(f"{TABS}.then(t => void t.select(__tab))")
    time.sleep(0.5)
    frames = page.eval("__frames")
    time.sleep(1.5)
    check("Sekmeye dönünce yeniden çiziyor", page.eval("__frames") > frames + 5)
    press("ctrl", "alt", "B")
    check("Ctrl+Alt+B öndeki pencereyi gizliyor", wait(lambda: not visible(pid), 5))

    # Tek kopya
    launch()
    shown = wait(lambda: visible(pid), 5)
    time.sleep(2)
    copies = sum((p.info["name"] or "").lower() == EXE.name.lower() for p in psutil.process_iter(["name"]))
    check("İkinci açılış var olan pencereyi getiriyor", shown and copies == 1, f"{copies} kopya")

    # Mini pencere: site yeni boyuta uymalı
    normal = rect(hwnd)
    press("ctrl", "alt", "M")
    time.sleep(2)
    mini = rect(hwnd)
    topmost = bool(user32.GetWindowLongW(hwnd, GWL_EXSTYLE) & WS_EX_TOPMOST)
    inside = page.eval("innerWidth") * page.eval("devicePixelRatio")
    grab("mini.png")
    check("Mini pencere küçülüyor ve üstte duruyor", topmost and mini[2] - mini[0] < 600, f"{normal} -> {mini}")
    check("Site pencereyle birlikte küçülüyor", abs(inside - (mini[2] - mini[0])) < 40, inside)
    press("ctrl", "alt", "M")
    time.sleep(2)
    check("Mini kapanınca eski haline dönüyor", rect(hwnd) == normal, rect(hwnd))

    # Kısayolu değiştirme
    ui.eval("document.getElementById('studio').click()")
    taken = ui.eval("__TAURI_INTERNALS__.invoke('keys_set', { id: 'toggle', keys: 'Ctrl+Alt+M' }).then(() => 'aldı', () => 'dolu')")
    invoke(ui, "keys_set", id="toggle", keys="Ctrl+Alt+N")
    show(pid)
    press("ctrl", "alt", "N")
    changed = wait(lambda: not visible(pid), 5)
    check("Kısayol değiştirilebiliyor", changed and taken == "dolu" and invoke(ui, "settings_get")["keys"]["toggle"] == "Ctrl+Alt+N", [changed, taken])

    # Sekmeyi kapatma: sayfası gider, geri açılınca kaldığı yerden gelir.
    show(pid)
    alive = lambda: any("example.com" in t["url"] for t in targets())
    was = alive()
    clicked = ui.eval("(() => { const tab = [...document.querySelectorAll('.web-tab')].find(one => one.textContent.includes('Example')); tab?.querySelector('[aria-label=\"Sekmeyi kapat\"]').click(); return Boolean(tab); })()")
    gone = wait(lambda: not alive(), 10, 0.1)
    ui.eval(f"{TABS}.then(t => void t.reopen())")
    back = wait(alive, 15, 0.1)
    check("Sekme kapanıyor ve geri açılıyor", was and clicked and gone and back, [was, clicked, bool(gone), bool(back)])
    stop(app)


class Shelf(http.server.BaseHTTPRequestHandler):
    """Tarayıcı sınamasının sitesi: bağlantılar, dosya indirme, tam ekran."""

    asked = {}

    def do_GET(self):
        path = self.path.split("?")[0]
        self.asked[path] = [self.path, self.headers.get("Sec-GPC"), self.headers.get("Cookie")]
        body, kind = b"", "text/html; charset=utf-8"
        if path == "/loop.wav":
            body, kind = (MUSIC / "gece_v1.wav").read_bytes(), "audio/wav"
        elif path == "/favicon.ico":
            self.send_error(404)
            return
        else:
            body = f"""<!doctype html><title>Sayfa {path}</title><body style="font:20px sans-serif"><h1>Sayfa {path}</h1>
            <a id=yeni href="/ikinci" target=_blank>yeni sekme</a> <a id=dosya href="/loop.wav" download>indir</a> <a id=ic href="/ucuncu">içeride</a></body>""".encode()
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        if path == "/loop.wav":
            self.send_header("Content-Disposition", 'attachment; filename="gitar döngüsü.wav"; filename*=UTF-8\'\'gitar%20d%C3%B6ng%C3%BCs%C3%BC.wav')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


def type_text(page, text, enter=True):
    page.send("Input.insertText", text=text)
    time.sleep(0.6)
    if enter:
        for kind in ("keyDown", "keyUp"):
            page.send("Input.dispatchKeyEvent", type=kind, key="Enter", code="Enter", windowsVirtualKeyCode=13, text="\r" if kind == "keyDown" else "")


def browser():
    """Bounce gerçek bir tarayıcı gibi: sekmeler, adres, geri, indirme, tam ekran, oturum."""
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Shelf)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    root = f"127.0.0.1:{server.server_port}"
    data = DATA / "data"
    for name in ("browser", "history", "downloads"):
        (data / f"{name}.json").unlink(missing_ok=True)
    app, _ = launch()
    pid = app.pid
    hwnd = wait(lambda: visible(pid), 30)
    ui = connect("tauri.localhost")
    # İlk açılış: karşılama soruları, bitince yeni sekme.
    title = "document.querySelector('.welcome h1')?.innerText ?? ''"
    hello = until(ui, f"({title}).includes('hoş geldin')", 20)
    time.sleep(1.5)
    grab("karsilama.png")
    forward = "document.querySelector('.welcome .foot .main').click()"
    seen, guarded = [], False
    for _ in range(8):
        ui.eval(forward)
        time.sleep(0.6)
        seen.append(ui.eval(title))
        if "engellesin" in seen[-1]:
            guarded = bool(until(ui, "document.querySelector('.welcome [aria-checked=true]')?.innerText.includes('Bounce Kalkan')", 20))
            grab("karsilama-engelleyici.png")
        if "Rengini" in seen[-1]:
            ui.eval("[...document.querySelectorAll('.look')].find(b => b.innerText.includes('Kor')).click()")
            time.sleep(0.4)
            worn = ui.eval("getComputedStyle(document.documentElement).getPropertyValue('--lime').trim()")
            grab("karsilama-renk.png")
            ui.eval("[...document.querySelectorAll('.look')].find(b => b.innerText.includes('Bounce')).click()")
    ui.eval(forward)
    check("İlk açılışta karşılama geliyor", bool(hello) and len(set(seen)) == 8 and guarded and worn == "#ff6a3d", [hello, seen, guarded, worn])
    ready = until(ui, "document.activeElement?.closest('.ask') && document.querySelectorAll('.favourite:not(.add)').length > 3", 20)
    names = ui.eval("[...document.querySelectorAll('.favourite > span:last-child')].map(b => b.innerText.trim())")
    check("Yeni sekme açılıyor, eski siteler favorilerde", bool(ready) and "Pinterest" in names and "Twitter" in names, names)
    # Hiç açılmamış favorinin simgesi kendi sitesinden gelir; siteye göre gelmeyen de olur.
    until(ui, "document.querySelectorAll('.favourite .face img').length > 3", 15)
    icons = ui.eval("Promise.all(['www.youtube.com', 'soundcloud.com', 'x.com', 'open.spotify.com', 'www.pinterest.com'].map(host => __TAURI_INTERNALS__.invoke('site_icon', { host }).then(one => [host, one?.length ?? 0])))")
    metrics["simgeler"] = icons
    shown = ui.eval("document.querySelectorAll('.favourite .face img').length")
    check("Favorilerin simgeleri geliyor", shown >= 1, [shown, icons])
    grab("tarayici.png")

    # Başlık çubuğu yok: sayfa pencerenin en üstünden başlar ama pencere hâlâ boyutlanabilir.
    corner = wintypes.POINT(0, 0)
    user32.ClientToScreen(hwnd, ctypes.byref(corner))
    outer = rect(hwnd)
    framed = user32.GetWindowLongW(hwnd, -16) & 0x00040000
    check("Pencerenin üstünde yalnızca sekmeler var", corner.y == outer[1] and bool(framed), [corner.y, outer, bool(framed)])

    type_text(ui, f"{root}/birinci")
    page = connect("/birinci")
    until(page, "document.readyState === 'complete' && Boolean(document.getElementById('yeni'))", 15)
    title = until(ui, "document.querySelector('.web-tab[aria-selected=true] .title')?.textContent.includes('Sayfa /birinci') && document.querySelector('.web-tab .title').textContent", 10)
    size = page.eval("[innerWidth, innerHeight]")
    inside = ui.eval("[innerWidth, innerHeight, document.getElementById('strip').offsetHeight + document.getElementById('tools').offsetHeight]")
    check("Yazılan adres sekmede açılıyor", bool(title) and size == [inside[0], inside[1] - inside[2]], [title, size, inside])
    grab("tarayici-site.png")

    page.eval("document.getElementById('yeni').click()")
    second = connect("/ikinci")
    order = until(ui, "document.querySelectorAll('.web-tab').length === 2 && [...document.querySelectorAll('.web-tab .title')].map(t => t.textContent)", 10)
    front = wait(lambda: second.eval("document.visibilityState") == "visible", 10, 0.1)
    check("Bağlantı yeni sekmede, öne açılıyor", bool(order) and front, order)
    until(second, "Boolean(document.getElementById('ic'))", 15)
    second.eval("document.getElementById('ic').click()")
    third = connect("/ucuncu")
    can = until(ui, "!document.querySelector('#tools [aria-label^=Geri]').disabled", 10)
    ui.eval("document.querySelector('#tools [aria-label^=Geri]').click()")
    back = wait(lambda: any("/ikinci" in t["url"] for t in targets()), 10, 0.1)
    check("Geri düğmesi çalışıyor", bool(can) and bool(back))

    kept = page.eval("(() => { window.__kutu = window.open('/kutu', 'k', 'width=420,height=320'); return Boolean(__kutu); })()")
    small = connect("/kutu")
    opener = until(small, "Boolean(window.opener)", 5)
    count = ui.eval("document.querySelectorAll('.web-tab').length")
    small.eval("void window.close()")
    check("Giriş pencereleri açan sayfayla konuşabiliyor", kept and bool(opener) and count == 2, [kept, opener, count])

    # Site öndeyken gerçek tuşlar
    show(pid)
    user32.SetForegroundWindow(hwnd)
    ui.eval(f"{TABS}.then(t => void t.select(t.tabs.list[0].id))")
    time.sleep(1)
    press("ctrl", "T")
    fresh = until(ui, "document.querySelectorAll('.web-tab').length === 3 && document.body.dataset.front === 'own'", 5)
    time.sleep(0.5)
    press("ctrl", "W")
    shut = until(ui, "document.querySelectorAll('.web-tab').length === 2", 5)
    check("Ctrl+T ve Ctrl+W site öndeyken de çalışıyor", bool(fresh) and bool(shut), [fresh, shut])

    # Öneri kutusu sitenin üstünde açılır
    ui.eval(f"{TABS}.then(t => void t.select(t.tabs.list[0].id))")
    time.sleep(0.6)
    ui.eval("document.getElementById('where').focus()")
    # Kutu seçili gelir: yazılan eskisinin yerine geçer.
    type_text(ui, "sou", enter=False)
    box = connect("pop.html")
    lines = until(box, "document.querySelectorAll('.row').length > 1 && [...document.querySelectorAll('.row')].map(r => r.innerText)", 10)
    time.sleep(1.2)
    grab("tarayici-oneri.png")
    asked = box.eval("[...document.querySelectorAll('.row')].map(r => r.innerText)")
    typed = ui.eval("document.getElementById('where').value")
    check("Adres önerileri sitenin üstünde görünüyor", bool(lines) and "soundcloud.com" in lines[0] and typed == "soundcloud.com", [asked, typed])
    metrics["oneri"] = asked
    ui.send("Input.dispatchKeyEvent", type="keyDown", key="Escape", code="Escape", windowsVirtualKeyCode=27)

    # İndirme
    page.eval("document.getElementById('dosya').click()")
    done = until(ui, "import('/js/browser/downloads.js').then(d => d.downloads.list[0]?.state === 'done' && d.downloads.list[0].path)", 20)
    grab("tarayici-indirme.png")
    kept = click(ui, "Kütüphaneye al")
    song = until(ui, "import('/js/library.js').then(l => l.all().some(t => t.name.includes('gitar döngüsü')))", 20)
    check("İndirilen şarkı kütüphaneye geçiyor", bool(done) and "gitar döngüsü" in done and kept and bool(song), [done, kept, song])

    # Reklam engelleme
    ask = "new Promise(done => { const s = document.createElement('script'); s.src = '%s'; s.onload = () => done('geldi'); s.onerror = () => done('gelmedi'); document.head.append(s); })"
    page.send("Network.enable")
    ads = page.eval(ask % "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js")
    fine = page.eval(ask % "https://code.jquery.com/jquery-3.7.1.min.js")
    check("Reklam adresleri engelleniyor, ötekiler açılıyor", ads == "gelmedi" and fine == "geldi", [ads, fine])

    # Gizlilik: bağlantıdaki takip ekleri, veri satma isteği, sitede engellemeyi kapatma
    was = page.eval("location.href")
    page.eval(f"void (location.href = 'http://{root}/takip?utm_source=a&q=trap%20beat&fbclid=z#son')")
    time.sleep(2)
    cut = page.eval("location.href")
    wish = page.eval("navigator.globalPrivacyControl")
    check("Bağlantıdaki takip ekleri siliniyor", cut == f"http://{root}/takip?q=trap%20beat#son" and Shelf.asked["/takip"][:2] == ["/takip?q=trap%20beat", "1"] and wish is True, [cut, Shelf.asked["/takip"], wish])
    ad = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"
    tries = []
    for on in (False, True):
        invoke(ui, "shield_site", host="127.0.0.1", on=on)
        time.sleep(2.5)
        page.eval("void location.reload()")
        time.sleep(2.5)
        tries.append(page.eval(ask % ad))
    check("Engelleme tek sitede kapatılıp açılıyor", tries == ["geldi", "gelmedi"] and invoke(ui, "privacy_get")["free"] == [], tries)
    invoke(ui, "privacy_strict", on=True)
    time.sleep(1)
    check("Sıkı koruma ayarı kalıyor", invoke(ui, "privacy_get")["strict"] is True)
    invoke(ui, "privacy_strict", on=False)
    page.eval(f"void (location.href = {json.dumps(was)})")
    time.sleep(2)

    # Tam ekran
    before = rect(hwnd)
    page.eval("document.documentElement.requestFullscreen().then(() => 1)")
    screen = [user32.GetSystemMetrics(0), user32.GetSystemMetrics(1)]
    full = wait(lambda: rect(hwnd)[2] - rect(hwnd)[0] == screen[0] and rect(hwnd)[3] - rect(hwnd)[1] == screen[1], 8, 0.1)
    time.sleep(1)
    seen = page.eval("[innerWidth * devicePixelRatio, innerHeight * devicePixelRatio]")
    grab("tarayici-tam.png")
    page.eval("document.exitFullscreen().then(() => 1)")
    restored = wait(lambda: rect(hwnd) == before, 8, 0.1)
    time.sleep(0.5)
    again = page.eval("innerHeight")
    check("Tam ekran bütün ekranı kaplıyor ve geri dönüyor", bool(full) and [round(one) for one in seen] == screen and bool(restored) and again == size[1], [rect(hwnd), before, seen, screen, again])

    # Ekranı kaplayınca üstten taşmaz
    invoke(ui, "window_act", action="big")
    time.sleep(1.5)
    corner = wintypes.POINT(0, 0)
    user32.ClientToScreen(hwnd, ctypes.byref(corner))
    grab("tarayici-buyuk.png")
    invoke(ui, "window_act", action="big")
    time.sleep(1)
    check("Büyütülünce kenarlar ekranda kalıyor", corner.y == 0 and corner.x == 0 and rect(hwnd) == before, [corner.x, corner.y, rect(hwnd), before])

    # Gizli sekme
    ui.eval(f"{TABS}.then(t => void t.open('http://{root}/gizli', {{ secret: true }}))")
    private = connect("/gizli")
    until(private, "document.readyState === 'complete'", 15)
    time.sleep(1.5)
    noted = ui.eval("import('/js/browser/books.js').then(b => b.books.history.map(h => h.url))")
    check("Gizli sekme geçmişe yazılmıyor", noted and not any("/gizli" in url for url in noted) and any("/birinci" in url for url in noted), noted)
    metrics["tarayici_uc_sekme"] = usage(pid, 5)
    engine = next(" ".join(one.cmdline()) for one in tree(pid) if one.name().lower() == "msedgewebview2.exe" and not any("--type=" in part for part in one.cmdline()))
    check("Motorun raporları kapalı", all(flag in engine for flag in ("--disable-breakpad", "--disable-domain-reliability", "--no-pings", "--force-webrtc-ip-handling-policy=default_public_interface_only", "msSmartScreenProtection")), engine[:900])
    # Engelleme listesindeki bu site, iş akışındaki ayarla sınamanın kendi sunucusuna bakar.
    tracker = f"http://05086715f4.com:{server.server_port}/izleyici.js"
    hidden = [private.eval(ask % tracker), "/izleyici.js" in Shelf.asked, private.eval(ask % "https://code.jquery.com/jquery-3.7.1.min.js"), Shelf.asked["/gizli"][:2]]
    private.eval(f"void (location.href = 'http://{root}/gizli2?gclid=1&q=a%20b#son')")
    time.sleep(2)
    hidden += [private.eval("location.href"), private.eval("navigator.globalPrivacyControl")]
    hidden.append(Shelf.asked["/gizli2"][:2])
    invoke(ui, "shield_site", host="127.0.0.1", on=False)
    time.sleep(2)
    private.eval("void location.reload()")
    time.sleep(2)
    private.eval(ask % tracker)
    hidden += [Shelf.asked["/gizli2"][1], "/izleyici.js" in Shelf.asked]
    invoke(ui, "shield_site", host="127.0.0.1", on=True)
    check("Gizli sekmede de engelleyici çalışıyor", hidden == ["gelmedi", False, "geldi", ["/gizli", "1"], f"http://{root}/gizli2?q=a%20b#son", True, ["/gizli2?q=a%20b", "1"], None, True], hidden)
    private.eval("document.cookie = 'iz=1; max-age=9000'")
    page.eval("document.cookie = 'iz=2; max-age=9000'")

    # Oturum
    time.sleep(1.5)
    stop(app)
    app, _ = launch(f"http://{root}/disaridan")
    ui = connect("tauri.localhost")
    outside = wait(lambda: any("/disaridan" in t["url"] for t in targets()), 20, 0.2)
    titles = until(ui, "document.querySelectorAll('.web-tab').length >= 3 && [...document.querySelectorAll('.web-tab .title')].map(t => t.textContent)", 10)
    loaded = [t["url"] for t in targets() if root in t["url"]]
    check("Sekmeler geri geliyor, dışarıdan gelen bağlantı açılıyor", bool(outside) and bool(titles) and "/gizli" not in " ".join(titles), [titles, loaded])
    launch(f"http://{root}/ikinci-kez")
    twice = wait(lambda: any("/ikinci-kez" in t["url"] for t in targets()), 15, 0.2)
    check("Açıkken gelen bağlantı da sekmede açılıyor", bool(twice))

    # Windows'a tarayıcı olarak tanınma: açılan komut gerçekten Bounce'u ve bağlantıyı göstermeli.
    import winreg

    def registry(key, name=""):
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key) as opened:
                return winreg.QueryValueEx(opened, name)[0]
        except OSError:
            return None

    said = ui.eval("__TAURI_INTERNALS__.invoke('browser_default').then(() => 'açıldı', String)")
    time.sleep(3)
    for process in psutil.process_iter(["name"]):
        if process.info["name"] in ("SystemSettings.exe", "ApplicationFrameHost.exe"):
            try:
                process.kill()
            except psutil.Error:
                pass
    command = registry(r"Software\Classes\BounceURL\shell\open\command") or ""
    place = registry(r"Software\RegisteredApplications", "Bounce") or "yok"
    known = [command, registry(place + r"\URLAssociations", "https"), registry(place, "ApplicationName")]
    exe = command.split('"')[1] if command.count('"') >= 4 else ""
    subprocess.Popen(command.replace("%1", f"http://{root}/windowsdan"))
    came = wait(lambda: any("/windowsdan" in t["url"] for t in targets()), 15, 0.2)
    check("Windows'a tarayıcı olarak tanınıyor", Path(exe).is_file() and known[1:] == ["BounceURL", "Bounce"] and bool(came), [said, known, bool(came)])

    # Chrome'daki favoriler: dosya yoksa bir tane konur, sonra silinir.
    marks = Path(os.environ["LOCALAPPDATA"]) / "Google/Chrome/User Data/Default/Bookmarks"
    mine = not marks.exists()
    if mine:
        marks.parent.mkdir(parents=True, exist_ok=True)
        inner = [{"type": "url", "name": "Çalma listem", "url": "https://ornek.com/liste"}]
        marks.write_text(json.dumps({"roots": {"bookmark_bar": {"children": [{"type": "folder", "name": "Müzik", "children": inner}]}, "other": {}, "synced": {}}}), "utf-8")
    brought = invoke(ui, "favourites_import")
    if mine:
        marks.unlink()
        check("Chrome'daki favoriler geliyor", {"title": "Çalma listem", "url": "https://ornek.com/liste"} in brought, brought[:4])
    # Her açılışta temiz başla
    # Motor çerezleri otuz saniyede bir diske yazar.
    Page(next(t for t in targets() if "/ikinci-kez" in t["url"])).eval("void (document.cookie = 'iz=2; max-age=9000')")
    time.sleep(35)
    stop(app)
    app, _ = launch(f"http://{root}/kirli")
    ui = connect("tauri.localhost")
    wait(lambda: "/kirli" in Shelf.asked, 20, 0.2)
    kept = Shelf.asked.get("/kirli", [None] * 3)[2]
    ui.eval("import('/js/browser/books.js').then(b => { b.set({ amnesia: true }); return 1; })")
    time.sleep(4)
    stop(app)
    app, _ = launch(f"http://{root}/temiz")
    ui = connect("tauri.localhost")
    wait(lambda: "/temiz" in Shelf.asked, 20, 0.2)
    time.sleep(2)
    left = ui.eval("import('/js/browser/books.js').then(b => b.books.history.map(h => h.url))")
    check("Temiz başla: çerez, geçmiş ve eski sekmeler gidiyor", kept == "iz=2" and Shelf.asked["/temiz"][2] is None and not any("/birinci" in one for one in left), [kept, Shelf.asked["/temiz"], left])
    stop(app)
    server.shutdown()
    for name in ("browser", "history", "downloads"):
        (data / f"{name}.json").unlink(missing_ok=True)


def tailored():
    """Biçim ayarları, uygulama simgesi, tek tıkla uzantı ve uzantının kutusu."""
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Shelf)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    root = f"127.0.0.1:{server.server_port}"
    for name in ("browser", "shape", "history", "downloads"):
        (DATA / "data" / f"{name}.json").unlink(missing_ok=True)
    (DATA / "data").mkdir(exist_ok=True)
    (DATA / "data/browser.json").write_text("{}", "utf-8")
    app, _ = launch(f"http://{root}/bicim")
    pid, ui = app.pid, connect("tauri.localhost")
    page = connect("/bicim")
    until(page, "document.readyState === 'complete'", 15)
    time.sleep(2)
    shape = "import('/js/browser/shape.js')"
    wide = page.eval("[innerWidth, innerHeight]")
    ui.eval(f"{shape}.then(s => {{ s.change({{ tabs: 'yan', sideWidth: 200, favbar: 'her' }}); return 1; }})")
    time.sleep(1.5)
    beside = page.eval("[innerWidth, innerHeight]")
    grab("bicim-solda.png")
    ui.eval(f"{shape}.then(s => {{ s.change({{ tabs: 'ust', tabLook: 'hap', whereLook: 'kose' }}); return 1; }})")
    time.sleep(1.2)
    grab("bicim-hap.png")
    check("Sekmeler solda durunca site yana çekiliyor", wide[0] - beside[0] == 200, [wide, beside])
    ui.eval(f"{TABS}.then(t => void t.open())")
    time.sleep(0.8)
    calm = ui.eval("!document.querySelector('.horizon') && Boolean(document.querySelector('.tailor-open'))")
    click(ui, "Özelleştir")
    time.sleep(1)
    grab("bicim-panel.png")
    check("Yeni sekme sade, Özelleştir paneli açılıyor", calm and ui.eval("Boolean(document.querySelector('.tailor'))"))

    # Simge: kısayol, pencere ve tepsi
    links = "$s = New-Object -ComObject WScript.Shell; Get-ChildItem \"$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs\",\"$env:USERPROFILE\\Desktop\" -Recurse -Filter Bounce.lnk | ForEach-Object { $s.CreateShortcut($_.FullName).IconLocation }"
    looks = lambda: subprocess.run(["powershell", "-NoProfile", "-Command", links], capture_output=True, text=True).stdout.split("\n")
    was = [one.strip() for one in looks() if one.strip()]
    done = ui.eval("import('/js/browser/face.js').then(f => f.wearFace(f.FACES[2]).then(() => 'tamam', String))")
    time.sleep(3)
    now = [one.strip() for one in looks() if one.strip()]
    big = user32.SendMessageW(visible(pid), 0x7F, 1, 0)
    grab("simge.png")
    ui.eval("import('/js/browser/face.js').then(f => f.wearFace(f.FACES[0]).then(() => 'tamam', String))")
    time.sleep(3)
    back = [one.strip() for one in looks() if one.strip()]
    check("Uygulama simgesi değişiyor ve geri dönüyor", done == "tamam" and bool(now) and all("simge" in one for one in now) and bool(big) and not any("simge" in one for one in back), [done, was, now, bool(big), back])

    # Uzantılar gerçek yayınlarından iner; GitHub'ın saatlik sınırı dolmuşsa sınama geçersiz sayılır.
    sent = {}
    for name in ("bitwarden", "darkreader"):
        began = time.time()
        sent[name] = [ui.eval(f"__TAURI_INTERNALS__.invoke('shop_get', {{ id: '{name}' }}).then(() => 'tamam', String)"), round(time.time() - began, 1)]
    sent["ublock"] = ui.eval("__TAURI_INTERNALS__.invoke('blocker_set', { who: 'ublock' }).then(() => 'tamam', String)")
    metrics["uzanti_indirme"] = sent
    asleep = any("cevap vermiyor" in str(one) for one in sent.values())
    time.sleep(6)
    ui.eval("import('/js/browser/bar.js').then(b => b.readShield())")
    front = f"{TABS}.then(t => void t.select(t.tabs.list.find(one => one.url.includes('/bicim')).id))"
    ui.eval(front)
    time.sleep(1.5)
    grab("uzantilar.png")
    listed = {one["id"]: [one["name"], one["on"], one["popup"], bool(one["icon"])] for one in invoke(ui, "extensions_list")}
    check("Bitwarden, uBlock ve Dark Reader tek tıkla geliyor", all(name in listed and listed[name][1] for name in ("bitwarden", "ublock", "darkreader")), [sent, listed], required=not asleep)
    page.eval("void location.reload()")
    time.sleep(4)
    ask = "new Promise(done => { const s = document.createElement('script'); s.src = '%s'; s.onload = () => done('geldi'); s.onerror = () => done('gelmedi'); document.head.append(s); })"
    # Kalkan'ın listesi kapalıyken bu isteği yalnızca uBlock durdurabilir; listelerini ilk açılışta hazırlar.
    ad = f"http://05086715f4.com:{server.server_port}/ubo.js"
    began, stopped = time.time(), False
    while time.time() - began < 60 and not stopped:
        Shelf.asked.pop("/ubo.js", None)
        page.eval(ask % ad)
        stopped = "/ubo.js" not in Shelf.asked
        time.sleep(0 if stopped else 4)
    metrics["ublock_hazir_sn"] = round(time.time() - began)
    chosen = invoke(ui, "privacy_get")["blocker"]
    invoke(ui, "blocker_set", who="yok")
    time.sleep(3)
    page.eval("void location.reload()")
    time.sleep(2)
    page.eval(ask % ad)
    without = "/ubo.js" in Shelf.asked
    invoke(ui, "blocker_set", who="ublock")
    time.sleep(6)
    check("uBlock reklamı engelliyor", stopped and chosen == "ublock" and without, [stopped, metrics["ublock_hazir_sn"], chosen, without], required=not asleep)
    ui.eval("import('/js/browser/bar.js').then(b => b.readShield())")
    time.sleep(1)
    names = ui.eval("[...document.querySelectorAll('.plug')].map(b => b.title)")
    seen_site = opened_page = False
    for plug in ("Bitwarden", "uBlock"):
        ui.eval(front)
        time.sleep(0.6)
        ui.eval(f"[...document.querySelectorAll('.plug')].find(b => b.title.includes('{plug}'))?.click()")
        time.sleep(7)
        grab(f"kutu-{plug.lower()}.png")
        open_ = [t["url"] for t in raw_targets() if t["url"].startswith("chrome-extension") and t["type"] in ("page", "webview")]
        inside = Page(next(t for t in raw_targets() if t["url"] == open_[0])).eval("document.body.innerText.slice(0, 200)") if open_ else None
        if plug == "uBlock" and open_:
            kutu = Page(next(t for t in raw_targets() if t["url"] == open_[0]))
            metrics["ublock_kutu"] = [open_[0], kutu.eval("[document.title, document.querySelector('#hostname')?.innerText, document.body.className].join(' | ')")]
            kutu.eval("(document.querySelector('[href*=\"dashboard.html\"]') ?? document.querySelector('#gotoDashboard'))?.click()")
            time.sleep(4)
            grab("kutu-ublock-ayar.png")
            metrics["ublock_ayar"] = [t["url"] for t in raw_targets() if t["url"].startswith("chrome-extension")]
            seen_site = "tabId=" in open_[0] and "127.0.0.1" in str(inside)
            opened_page = any("dashboard.html" in t["url"] for t in raw_targets())
        ui.eval("__TAURI_INTERNALS__.invoke('bubble_hide').then(() => 1)")
        time.sleep(1)
        shut = not [t for t in raw_targets() if t["url"].startswith("chrome-extension") and t["type"] in ("page", "webview")]
        check(f"{plug} kutusu açılıp kapanıyor", len(open_) == 1 and bool(inside) and shut, [names, open_, inside, shut], required=not asleep)
    check("uBlock kutusu arkadaki siteyi görüyor, ayarları açılıyor", seen_site and opened_page, [metrics.get("ublock_kutu"), opened_page, metrics.get("ublock_ayar")], required=not asleep)
    metrics["acilan_sayfalar"] = [[t["type"], t["url"][:120]] for t in raw_targets()]

    # Tek bir istek bile düşerse Tauri yavaş yola geçer ve şarkı sayı dizisi olarak gelir.
    song = str(MUSIC / "gece_v1.wav")
    ui.eval("document.getElementById('studio').click()")
    until(ui, f"{ROWS}.length > 0", 20)
    click(ui, "Visualizer")
    desk = "document.querySelector('.visual iframe')?.contentWindow"
    playing = until(ui, f"{desk}?.signalform?.audio.media?.duration > 5", 40)
    time.sleep(1)
    grab("ublock-sarki.png")
    road = ui.eval(f"__TAURI_INTERNALS__.invoke('track_audio', {{ path: {json.dumps(song)} }}).then(b => b instanceof ArrayBuffer ? 'hızlı' : 'yavaş', String)")
    asked = ui.eval("performance.getEntriesByType('resource').map(one => one.name).filter(name => name.startsWith('http://ipc.localhost/')).slice(-3)")
    check("uBlock açıkken şarkı açılıyor, hızlı yol sürüyor", playing and road == "hızlı", [bool(playing), road, asked, ui.eval("document.querySelector('#toasts').innerText")], required=not asleep)
    invoke(ui, "passwords_set", who="bitwarden")
    check("Şifre seçimi kalıyor", invoke(ui, "privacy_get")["passwords"] == "bitwarden")
    invoke(ui, "passwords_set", who="bounce")
    invoke(ui, "blocker_set", who="kalkan")
    for name in ("bitwarden", "darkreader", "ublock"):
        ui.eval(f"__TAURI_INTERNALS__.invoke('extension_set', {{ id: '{name}', on: null }}).then(() => 1, String)")
    left = sorted(one["id"] for one in invoke(ui, "extensions_list"))
    check("Uzantılar temiz kaldırılıyor", not {"bitwarden", "darkreader", "ublock"} & set(left), left)
    ui.eval(f"{shape}.then(s => {{ s.reset(); return 1; }})")
    time.sleep(1)

    # Hızlı yol kapansa da şarkı açılmalı, dosya sağlam yazılmalı. Bundan sonra bu pencere hep yavaş yolda.
    folder = OUT.resolve() / "yavas-yol"
    folder.mkdir(parents=True, exist_ok=True)
    fallen = ui.eval(
        f"""(async () => {{ window.fetch = async () => {{ throw new TypeError('deneme'); }};
        const [audio, backend] = await Promise.all(['audio', 'backend'].map(name => import(`/js/${{name}}.js`)));
        audio.release();
        const song = await audio.load({{ path: {json.dumps(song)}, modified: -1 }}, {{ keep: false }});
        const file = await backend.writeFile({json.dumps(str(folder))}, 'parca.bin', new Blob([new Uint8Array(1.5 * 1048576).fill(172), 'son']));
        return [song.numberOfChannels, song.sampleRate, Math.round(song.duration), file]; }})().catch(error => [String(error?.message ?? error)])"""
    )
    whole = len(fallen) == 4 and Path(fallen[3]).read_bytes() == b"\xac" * 1572864 + b"son"
    check("Yavaş yolda da şarkı açılıyor, dosya sağlam yazılıyor", whole and fallen[2] > 20, fallen)
    stop(app)
    server.shutdown()
    for name in ("browser", "shape", "history", "downloads"):
        (DATA / "data" / f"{name}.json").unlink(missing_ok=True)


ONLY = [name.strip() for name in os.environ.get("ADIMLAR", "").split(",") if name.strip()]


# Konuşmada her kelimenin gerçekten başladığı saniye.
SPOKEN = [(word, float(at)) for word, at in (one.split() for one in """And 0.38, so 0.64, my 1.04, fellow 1.32, Americans 1.68,
ask 3.36, not 4.04, what 5.40, your 5.66, country 5.94, can 6.48, do 6.70, for 6.96, you 7.14,
ask 8.24, what 8.64, you 8.90, can 9.22, do 9.44, for 9.68, your 9.84, country 10.08""".replace("\n", " ").split(", "))]


FAKE_BROWSER = """class Sahte { static void Main(string[] a) {
  string to = System.Environment.GetEnvironmentVariable("LOCALAPPDATA") + "\\\\Kuzuw\\\\Bounce\\\\acilan.txt";
  System.IO.File.AppendAllText(to, "[" + string.Join("|", a) + "]\\n"); } }"""


def english():
    """İngilizce arayüz: bütün sayfalar açılır, düğmelerde Türkçe harf kalmaz."""
    app, _ = launch(BOUNCE_DIL="en")
    ui = studio()
    time.sleep(1)
    more(ui)
    names = ui.eval("[...document.querySelectorAll('#tabs button[title]')].map(b => b.title)")
    # Şarkı ve klasör adları kullanıcınındır, çevrilmez.
    own = {Path(track["name"]).stem for track in invoke(ui, "tracks_list")} | {Path(folder).name for folder in invoke(ui, "settings_get")["folders"]} | {"BAŞLIK", "Türkçe", "Işık sönünce"}
    left = {}
    for name in [*names, "Settings"]:
        ui.eval(f"[...document.querySelectorAll('#rail button')].find(b => b.title === {json.dumps(name)})?.click()")
        time.sleep(2)
        found = ui.eval("[...document.querySelectorAll('#rail button, :is(#view, #visual:not([hidden])) :is(button, h1, h2)')].map(b => b.innerText.trim() || b.title).filter(t => /[çğışöüÇĞİÖŞÜ]/.test(t))")
        found = [text for text in found if not any(one in text for one in own)]
        if found:
            left[name] = found[:6]
    road = ui.eval("import('/js/backend.js').then(b => new Promise(r => { let why = 'hızlı'; b.onSlow(text => { why = text; }); setTimeout(() => r(why), 300); }))")
    grab("ingilizce.png")
    check("Arayüz İngilizce açılıyor", "Library" in names and "Settings" in ui.eval("document.getElementById('rail').innerText") and not left and road == "hızlı", [names, left, road])
    stop(app)


def media():
    """İndirici: programlar iner, dosya çevrilir, bağlantıdan ses gelir. Site yerine bu bilgisayardaki sunucu;
    gerçek siteler GitHub'ın makinelerini sık sık geri çevirdiği için yalnızca bilgi olarak denenir."""
    from functools import partial
    from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

    def make(source, kind, **more):
        try:
            return invoke_long(ui, "media_make", id=kind, **{"from": source}, kind=kind, height=None, **more)
        except RuntimeError as error:
            return str(error)

    app, _ = launch()
    ui = studio()
    started = time.perf_counter()
    before = invoke(ui, "media_status")
    said = invoke_long(ui, "media_setup", id="kurulum")
    after = invoke(ui, "media_status")
    check("İndirici kuruluyor", not before["ready"] and before["megabytes"] > 100 and after["ready"], [before, said, after, round(time.perf_counter() - started, 1)])
    song = MUSIC / "gece_v1.wav"
    made = {}
    for kind in ("mp3", "flac", "m4a", "ogg", "wav"):
        one = make(str(song), kind)
        made[kind] = [Path(one["place"]).suffix, one["size"]] if isinstance(one, dict) else one
    check("Dosya beş ses türüne çevriliyor", all(isinstance(one, list) and one[0] == f".{kind}" and one[1] > 50_000 for kind, one in made.items()), made)

    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(MUSIC)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    link = f"http://127.0.0.1:{server.server_port}/gece_v1.wav"
    one = make(link, "mp3")
    check("Bağlantıdan MP3 iniyor", isinstance(one, dict) and one["place"].endswith(".mp3") and one["size"] > 50_000 and Path(one["place"]).is_file(), one)
    again = make(link, "mp3")
    check("Aynı adlı dosya eskisinin yerine geçmiyor", isinstance(again, dict) and isinstance(one, dict) and again["place"] != one["place"] and Path(again["place"]).is_file(), again)
    part = make(link, "wav", cut=[1, 2.5])
    length = soundfile.info(part["place"]).duration if isinstance(part, dict) else 0
    check("Yalnızca seçilen aralık iniyor", abs(length - 1.5) < 0.05, [length, part])
    look = invoke_long(ui, "media_look", url=link)
    check("İndirmeden önce bağlantıya bakılıyor", look["title"].startswith("gece_v1") and look["items"] == [], look)
    left = [str(path) for path in Path(one["place"]).parent.glob(".inen")] if isinstance(one, dict) else ["?"]
    check("Yarım dosya kalmıyor", not left, left)
    server.shutdown()
    bad = make("C:\\Windows\\win.ini", "mp3")
    check("Ses ya da video olmayan dosya açılmıyor", not isinstance(bad, dict) or "place" not in bad, bad)

    click(ui, "İndirici")
    time.sleep(1)
    grab("indirici.png")
    real = {}
    for name, address in {"youtube": "https://www.youtube.com/watch?v=jNQXAC9IVRw", "soundcloud": "https://soundcloud.com/forss/flickermood"}.items():
        one = make(address, "mp3")
        real[name] = one["size"] if isinstance(one, dict) and "size" in one else one
    check("Gerçek sitelerden iniyor", all(isinstance(one, int) for one in real.values()), real, required=False)
    stop(app)


def own_browser():
    """Kendi derlediğimiz tarayıcı kuruluyken: siteler onda açılır, taşınma klasörü okunur,
    `bounce-studio:` yalnızca pencereyi açar. Yerine, çağrıldığı komutu yazan küçük bir program konur."""
    import sqlite3
    import winreg

    door = r"Software\Classes\bounce-studio"
    home = Path(os.environ["LOCALAPPDATA"]) / "Kuzuw" / "Bounce"
    program, seen = home / "Application" / "chrome.exe", home / "acilan.txt"
    if program.exists():
        raise RuntimeError("Bu bilgisayarda gerçek tarayıcı kurulu, sahtesi üstüne yazılmaz")

    def opened():
        return seen.read_text("utf-8").split("\n")[:-1] if seen.exists() else []

    def registered():
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, door + r"\shell\open\command") as key:
                return winreg.QueryValueEx(key, "")[0]
        except OSError:
            return None

    (DATA / "data").mkdir(exist_ok=True)
    visits = [{"url": f"https://ornek{i}.com/ş?a={i}&b=1", "title": f"Sayfa {i} çok 'özel'", "visits": i + 1, "at": 1_790_000_000_000 + i} for i in range(900)]
    (DATA / "data/history.json").write_text(json.dumps(visits), "utf-8")
    (DATA / "data/browser.json").write_text(json.dumps({"favourites": [{"title": "Örnek & <b>", "url": "https://ornek.com/?a=1&b=2"}], "tabs": [{"url": TEST_PAGE, "title": "Kalan"}], "active": -1}), "utf-8")
    app, _ = launch()
    ui = studio()
    before = invoke(ui, "browsers_get")
    check("Tarayıcımız kurulu değilken hiçbir şey değişmiyor", before == {"list": [], "now": "eski"} and registered() is None and ui.eval("document.getElementById('new-tab').title") == "Yeni sekme (Ctrl + T)", [before, registered()])
    stop(app)

    source = home / "sahte.cs"
    program.parent.mkdir(parents=True)
    source.write_text(FAKE_BROWSER, "utf-8")
    compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    subprocess.run([str(compiler), "/nologo", "/target:winexe", f"/out:{program}", str(source)], check=True)
    try:
        app, _ = launch()
        pid, ui = app.pid, connect("tauri.localhost")
        front = until(ui, "document.body.dataset.front === 'studio' && document.getElementById('new-tab').title.startsWith('Tarayıcıyı')", 25)
        ui.eval("document.getElementById('new-tab').click()")
        blank = wait(lambda: opened() == ["[]"], 10, 0.1)
        # Başka programda tıklanan bağlantı: pencere tepsideyken gelir, öne çıkmadan tarayıcıya geçer.
        close_to_tray(pid)
        link = "https://example.com/yol?a=1&b=%22iki%22"
        launch(link)[0].wait(15)
        sent = wait(lambda: opened()[-1] == f"[{link}]", 10, 0.1)
        time.sleep(1)
        quiet_window = not visible(pid)
        tabs = ui.eval("document.querySelectorAll('.web-tab').length")
        check("Siteler ve bağlantılar kendi tarayıcımızda açılıyor", bool(front and blank and sent) and quiet_window and tabs == 0, [front, opened(), quiet_window, tabs])

        # Web sayfasının çalabildiği kapı: ne yazarsa yazsın yalnızca pencere gelir.
        command = wait(registered, 10, 0.2) or ""
        count = len(opened())
        song = MUSIC / "gece_v1.wav"
        ui.eval("window.__gelen = 0; __TAURI_INTERNALS__.invoke('plugin:event|listen', { event: 'things', target: { kind: 'Any' }, handler: __TAURI_INTERNALS__.transformCallback(() => { window.__gelen++; }) })")
        os.startfile(f"bounce-studio://al?dosya={song.as_posix()}")
        shown = wait(lambda: visible(pid), 10, 0.1)
        launch("--kapi", "bounce-studio:", "--al", str(song))[0].wait(15)
        time.sleep(1.5)
        idle = ui.eval("window.__gelen") == 0 and len(opened()) == count
        check("Stüdyo adresi yalnızca pencereyi açıyor", '" --kapi "%1"' in command and bool(shown) and idle, [command, bool(shown), idle])

        # Tarayıcının kendi düğmesi: şarkı gelir ama sorulmadan kütüphaneye girmez.
        launch("--al", r"C:\Windows\win.ini", str(song), r"\\localhost\c$\a.wav")[0].wait(15)
        asked = until(ui, "document.getElementById('toasts').innerText", 10) or ""
        grab("studyoya-gonder.png")
        arrived = ui.eval("import('/js/browser/downloads.js').then(d => d.downloads.list.filter(one => one.path.endsWith('.wav') || one.path.endsWith('.ini')).map(one => [one.path, Boolean(one.kept)]))")
        check("Tarayıcıdan gelen şarkı önce soruluyor", "gece_v1.wav geldi" in asked and "Kütüphaneye al" in asked and arrived and arrived[0] == [str(song), False] and not any(".ini" in one[0] for one in arrived), [asked, arrived])

        # Taşınma
        ui.eval("document.getElementById('look').click()")
        time.sleep(0.5)
        click(ui, "Tarayıcı")
        time.sleep(0.5)
        click(ui, "Hazırla")
        until(ui, "document.querySelector('.settings ol') !== null", 15)
        grab("tasinma.png")
        folder = Path(os.environ["LOCALAPPDATA"]) / DATA.name / "tasinma"
        base = sqlite3.connect(folder / "Default/History")
        sound = base.execute("PRAGMA integrity_check").fetchall()
        rows = base.execute("SELECT u.url, u.title, v.visit_time, u.visit_count FROM urls u JOIN visits v ON u.id = v.url WHERE hidden = 0 AND (transition & 0x20000000) != 0 ORDER BY u.id").fetchall()
        base.close()
        marks = json.loads((folder / "Default/Bookmarks").read_text("utf-8"))["roots"]["bookmark_bar"]["children"]
        page = (folder / "favoriler.html").read_text("utf-8")
        fine = sound == [("ok",)] and len(rows) == 900 and rows[0] == (visits[0]["url"], visits[0]["title"], (1_790_000_000_000 + 11_644_473_600_000) * 1000, 1)
        named = [one["name"] for one in marks] == ["Örnek & <b>"] and 'HREF="https://ornek.com/?a=1&amp;b=2"' in page
        check("Taşınma klasörü okunuyor", fine and named and (folder / "Bounce.bounce-tema").is_file(), [sound, len(rows), rows[:1], marks[:1]])
        click(ui, "Dosyaları sil")
        check("Taşınma dosyaları siliniyor", bool(wait(lambda: not folder.exists(), 5, 0.1)))

        # Eskiye dönüş
        count = len(opened())
        ui.eval("(() => { const s = document.querySelector('[aria-label=\"Siteleri kim açsın\"]'); s.value = 'eski'; s.dispatchEvent(new Event('change')); })()")
        until(ui, "document.getElementById('new-tab').title.startsWith('Yeni sekme') && document.querySelectorAll('.web-tab').length === 1", 5)
        ui.eval(f"{TABS}.then(t => void t.open({json.dumps(TEST_PAGE)}))")
        inside = connect("example.com")
        check("Eski yerleşik tarayıcıya dönülüyor", bool(inside) and len(opened()) == count and ui.eval("document.querySelectorAll('.web-tab').length") == 2, opened())
        stop(app)
    finally:
        shutil.rmtree(home, ignore_errors=True)
        (DATA / "data/browser.json").write_text("{}", "utf-8")
        (DATA / "data/history.json").unlink(missing_ok=True)
        for part in (r"\shell\open\command", r"\shell\open", r"\shell", r"\DefaultIcon", ""):
            try:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, door + part)
            except OSError:
                pass


def timing():
    """Zamanı bozulmuş sözler düğmeyle sese oturur; kelime düzeltmek zamanları bozmaz."""
    song = str(MUSIC / "jfk.mp3")
    app, _ = launch()
    ui = studio()
    until(ui, f"{ROWS}.length > 0", 20)
    project = invoke(ui, "project_load", path=song)
    project["lyrics"].pop("tuned", None)
    for word in (word for line in project["lyrics"]["lines"] for word in line):
        word["start"], word["end"] = word["start"] + 0.7, word["end"] + 0.7
    invoke(ui, "project_save", path=song, project=project)
    open_song(ui, "jfk", "Kes ve sözlerini düzenle")
    until(ui, "document.querySelectorAll('.line p').length > 0", 15)
    grab("zaman-once.png")
    started = time.perf_counter()
    click(ui, "Zamanları düzelt")
    until(ui, "document.querySelector('dialog[open]')?.innerText.includes('Kelime zamanlayıcı')", 10)
    time.sleep(0.5)
    click(ui, "İndir")
    said = wait(lambda: ui.eval("document.querySelector('#toasts').innerText"), 900, 0.5)
    metrics["zaman_duzeltme_sn"] = round(time.perf_counter() - started, 1)
    grab("zaman-sonra.png")
    time.sleep(1.5)

    def far():
        words = [word for line in invoke(ui, "project_load", path=song)["lyrics"]["lines"] for word in line]
        return words, [round(word["start"] - at, 2) for word, (_, at) in zip(words, SPOKEN)]

    words, off = far()
    check("Kelimeler söylendikleri ana oturuyor", len(words) == len(SPOKEN) and max(map(abs, off)) < 0.15 and "oturdu" in (said or ""), [said, off])
    began = time.perf_counter()
    quick = invoke(ui, "lyrics_align", path=song, lines=[words], language="en", reach=1.0, quick=True)
    metrics["zaman_hizli_ms"] = round((time.perf_counter() - began) * 1000)
    check("Dinlenmiş şarkıda oturtma beklemeden oluyor", quick and metrics["zaman_hizli_ms"] < 700, metrics["zaman_hizli_ms"])
    ui.eval("(() => { const p = document.querySelector('.line p'); p.focus(); p.textContent = p.textContent.replace('fellow', 'dear old'); p.blur(); })()")
    time.sleep(2)
    after, _ = far()
    bare = lambda text: "".join(plain(text))
    texts = [bare(word["text"]) for word in after]
    kept = {bare(word): at for word, at in SPOKEN[:5]}
    moved = [round(word["start"] - kept[text], 2) for word, text in list(zip(after, texts))[:6] if text in kept]
    spot = next((word["start"] for word, text in zip(after, texts) if text == "dear"), 0)
    check("Kelime düzeltince öbürleri yerinde kalıyor", "old" in texts and len(moved) == 4 and max(map(abs, moved)) < 0.15 and 1.0 < spot < 1.7, [texts[:7], moved, spot])
    stop(app)


def reborn(began, timeout=120):
    """Uygulamanın `began`dan sonra kendi kendine açılmış kopyası."""
    def look():
        for one in psutil.process_iter(["name", "create_time"]):
            if (one.info["name"] or "").lower() == EXE.name.lower() and one.info["create_time"] > began:
                return one
    return wait(look, timeout, 0.5)


def moving():
    """Bütün veri D diskine gider, döner, yine gider; her seferinde Bounce kendisi açılır."""
    if not Path("D:/").is_dir():
        return
    place = Path("D:/bounce taşıma & deneme")
    place.mkdir(exist_ok=True)
    roots = [Path(os.environ[name]) / "io.github.kuzuw.bounce" for name in ("LOCALAPPDATA", "APPDATA")]
    launch()
    ui = studio()
    until(ui, f"{ROWS}.length > 0", 20)
    ui.eval("localStorage.setItem('tasima', 'burada')")
    time.sleep(7)
    songs = ui.eval(f"{ROWS}.length")
    seen = []
    for target in (str(place), None, str(place)):
        began = time.time()
        ui.eval(f"void __TAURI_INTERNALS__.invoke('home_move', {{ path: {json.dumps(target)} }}).catch(e => window.__olmadi = String(e))")
        fresh = reborn(began)
        took = round(time.time() - began, 1)
        time.sleep(4)
        ui = studio()
        until(ui, f"{ROWS}.length > 0", 20)
        state = invoke(ui, "home_state")
        real = [os.path.realpath(root) for root in roots]
        seen.append({
            "sn": took, "acildi": bool(fresh), "sarki": ui.eval(f"{ROWS}.length"), "oturum": ui.eval("localStorage.getItem('tasima')"),
            "yer": real, "durum": state, "yerinde": all(one.startswith("D:") == bool(target) for one in real),
        })
        time.sleep(3)
    click(ui, "Ayarlar")
    click(ui, "Paketler ve depolama")
    time.sleep(2)
    grab("tasindi.png")
    metrics["tasima_sn"] = [one["sn"] for one in seen]
    leftovers = [str(one) for root in roots for one in root.parent.glob("io.github.kuzuw.bounce.*")]
    good = all(one["acildi"] and one["sarki"] == songs and one["oturum"] == "burada" and one["yerinde"] and not one["durum"]["failed"] for one in seen)
    check("Bütün veri D diskine taşınıyor ve geri dönüyor", good and not leftovers, [seen, leftovers])
    for one in psutil.process_iter(["name"]):
        if (one.info["name"] or "").lower() == EXE.name.lower():
            one.kill()
    time.sleep(2)


def everywhere():
    """Bounce'un her sayfasına, gerçek arka uçla, bir kez girer. Günlükte hata kalmamalı."""
    app, _ = launch()
    ui = studio()
    until(ui, f"{ROWS}.length > 0", 20)
    missing = []
    for action, sign in (
        ("Kes ve sözlerini düzenle", ".wave"),
        ("Short videosu yap", ".produce"),
        ("Beat olarak yayına hazırla", ".beat-form"),
        ("MP3 ya da WAV çıkar", "dialog[open]"),
        ("SoundCloud’a yükle", "dialog[open], #toasts button"),
    ):
        open_song(ui, "gece_v1", action)
        if not until(ui, f"Boolean(document.querySelector('{sign}'))", 15):
            missing.append(action)
        time.sleep(1)
        ui.eval("document.querySelector('dialog[open]')?.close(); document.querySelector('.menu')?.remove()")
    for mode in ("gelismis", "basit"):
        ui.eval(f"localStorage.setItem('kip', '{mode}'); location.reload()")
        time.sleep(3)
        ui.eval("document.getElementById('studio').click()")
        time.sleep(0.5)
        more(ui)
        pages = "document.querySelectorAll('#tabs button[title]:not(.more-pages, .icon)')"
        for name in ui.eval(f"[...{pages}].map(b => b.title)"):
            ui.eval(f"[...{pages}].find(b => b.title === {json.dumps(name)}).click()")
            time.sleep(1.5)
            if name and not ui.eval("document.querySelector('#view').childElementCount || document.querySelector('#visual:not([hidden])')?.childElementCount || !document.querySelector('#montage')?.hidden || !document.querySelector('#guest')?.hidden"):
                missing.append(name)
            tabs = "document.querySelectorAll(':is(#view, #visual:not([hidden])) :is(.page-tabs button, [role=tab])')"
            for one in range(ui.eval(f"{tabs}.length")):
                ui.eval(f"{tabs}[{one}]?.click()")
                time.sleep(0.5)
    click(ui, "Ayarlar")
    for name in ("Paketler ve depolama", "Kısayollar", "Menü", "Güncelleme ve yardım", "Görünüm"):
        if not click(ui, name):
            missing.append(name)
        time.sleep(1)
    for name in ("gecmis", "indirilenler", "favoriler", "uzantilar", "ayarlar", "yeni"):
        ui.eval(f"{TABS}.then(t => void t.open('bounce:{name}'))")
        time.sleep(0.8)
        if not ui.eval("document.getElementById('own').childElementCount"):
            missing.append(name)
        if name == "ayarlar":
            grab("tarayici-ayarlar.png")
    check("Bütün sayfalar açılıyor", not missing, missing)
    stop(app)


def quiet():
    """Bütün sınama boyunca arka planda sessizce oluşan hatalar."""
    path = Path(os.environ["LOCALAPPDATA"]) / "io.github.kuzuw.bounce/gunluk.txt"
    text = path.read_text("utf-8")
    (OUT / "gunluk.txt").write_text(text, "utf-8")
    bad = sorted({line[20:] for line in text.splitlines() if " HATA " in line or "ÇÖKME" in line})
    check("Arka planda sessiz hata yok", not bad, bad)
    # "sayı dizisi" satırı, yavaş yolu bile bile açan sınamadandır.
    closed = [line[20:] for line in text.splitlines() if "Hızlı yol kapandı" in line and "sayı dizisi" not in line]
    check("Hızlı yol kendiliğinden hiç kapanmıyor", not closed, closed, required=False)


def updates():
    """Yeni sürüm iner, kurulur ve Bounce kendisi yeniden açılır. Kurulum, az önce derlenenin aynısıdır."""
    sites = Sites()
    sites.setup = max(Path("src-tauri/target/release/bundle/nsis").glob("*-setup.exe"), key=os.path.getmtime).read_bytes()
    app, _ = launch(BOUNCE_DENEME_KAPISI=str(sites.port))
    ui = studio()
    time.sleep(3)
    answer = lambda command, **values: ui.eval(f"__TAURI_INTERNALS__.invoke({command!r}, {json.dumps(values)}).then(value => value ?? 'tamam', String)")
    news = answer("update_check")
    sites.broken = True
    broken = answer("update_fetch")
    early = answer("update_install")
    check("Bozuk inen sürüm kurulmuyor", news["version"] == "9.9.9" and "bozuldu" in broken and "eksik" in early, [news, broken, early])
    sites.broken = False
    ui.eval("void location.reload()")
    offered = until(ui, "document.querySelector('#update button')?.innerText.includes('9.9.9')", 60)
    click(ui, "9.9.9 hazır, kur")
    time.sleep(1)
    grab("guncelleme.png")
    began = time.time()
    click(ui, "Şimdi kur")
    closed = wait(lambda: app.poll() is not None, 20, 0.2)
    fresh = reborn(began)
    metrics["guncelleme_sn"] = round(time.time() - began)
    time.sleep(6)
    ui = studio()
    rows = until(ui, "document.querySelectorAll('.tracks tbody tr').length > 0", 20)
    grab("guncelleme-sonrasi.png")
    check("Güncelleme kuruluyor, Bounce kendisi açılıyor", offered and closed and fresh and rows, [bool(offered), bool(closed), str(fresh), bool(rows), metrics["guncelleme_sn"]])
    check("Güncelleme kimlik göndermiyor", not sites.problems, sites.problems)
    for one in psutil.process_iter(["name"]):
        if (one.info["name"] or "").lower() == EXE.name.lower():
            one.kill()


def step(name, action):
    # Adında virgül olan adım, virgülden önceki kısmıyla seçilir.
    if ONLY and name.split(",")[0] not in ONLY:
        return
    try:
        action()
    except Exception as error:
        grab(f"hata-{len(checks)}.png")
        check(name, False, repr(error)[:600])
        for process in psutil.process_iter(["name"]):
            if (process.info["name"] or "").lower() in (EXE.name.lower(), "msedgewebview2.exe"):
                try:
                    process.kill()
                except psutil.Error:
                    pass
        time.sleep(2)


write_song(MUSIC / "gece_v1.wav")
urllib.request.urlretrieve(SAMPLES + "jfk.mp3", MUSIC / "jfk.mp3")
DATA.mkdir(parents=True, exist_ok=True)
(DATA / "settings.json").write_text(
    json.dumps({"folders": [str(MUSIC)], "sites": [{"id": "1", "title": "Deneme", "url": TEST_PAGE}]}), "utf-8"
)
warmup, _ = launch()  # İlk çalıştırma WebView2 profilini kurar, ölçüme girmez.
time.sleep(15)
stop(warmup)

step("İlk açılışlar", cold_starts)
step("Açılış ölçümü", start_times)
step("Gizli açılış", hidden_start)
step("Kütüphane, editör ve sözler", library)
step("Kelime zamanları", timing)
step("Dışa aktarma ve fikirler", outputs)
step("Hesaplar", accounts)
step("Shorts", shorts)
step("Visualizer", visualizer)
step("Beat", beats)
step("Paketler ve montaj", packages)
# Ekran kartı olmayan makinede yirmi dakika sürer; yalnızca söz motoru değişince.
if os.environ.get("SOZ") or "Şarkı sözü" in ONLY:
    step("Şarkı sözü", singing)
step("PhotoCraft, LightCraft ve EffectCraft", crafts)
step("LYNX SHARE", native)
step("Skin ve uzantılar", skins)
step("Tarayıcı", browser)
step("Özelleştirme", tailored)
step("İndirici", media)
step("İngilizce", english)
step("Kendi tarayıcımız", own_browser)
step("Sekmeler ve tepsi", session)
step("Her sayfa", everywhere)
# Bundan sonrası verisi D diskinde olan bir Bounce'ta sınanır.
step("Diske taşıma", moving)
# Uygulamayı yeniden kurduğu için en sonda.
step("Güncelleme", updates)
step("Sessiz hatalar", quiet)
shutil.rmtree(MUSIC, ignore_errors=True)

metrics["exe_mb"] = round(EXE.stat().st_size / 2**20, 2)
(OUT / "sonuc.json").write_text(
    json.dumps({"testler": checks, "olcumler": metrics}, ensure_ascii=False, indent=2), "utf-8"
)
sys.exit(any(c["required"] and not c["ok"] for c in checks))
