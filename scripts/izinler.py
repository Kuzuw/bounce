"""Arayüzün çağırdığı her komut üç yerde de yazılı mı: main.rs, build.rs ve izin dosyaları."""
import json
import pathlib
import re
import sys

root = pathlib.Path(__file__).resolve().parent.parent
rust = root / "src-tauri"
handler = re.search(r"generate_handler!\[(.*?)\]", (rust / "src/main.rs").read_text("utf-8"), re.S)[1]
handled = set(re.findall(r"(\w+)\s*(?:,|$)", handler))
listed = set(re.findall(r'^\s*"(\w+)",$', (rust / "build.rs").read_text("utf-8"), re.M))
allowed = set()
for file in (rust / "capabilities").glob("*.json"):
    for one in json.loads(file.read_text("utf-8"))["permissions"]:
        if isinstance(one, str) and one.startswith("allow-"):
            allowed.add(one[6:].replace("-", "_"))
called = set()
for file in (root / "ui/js").rglob("*.js"):
    if "lib" not in file.parts:
        called |= set(re.findall(r"\bcall\('(\w+)'", file.read_text("utf-8")))
bad = []
for name, have in (("main.rs", handled), ("build.rs", listed), ("capabilities", allowed)):
    bad += [f"{one}: {name} içinde yok" for one in sorted(called - have)]
bad += [f"{one}: build.rs içinde yok" for one in sorted(handled - listed)]
bad += [f"{one}: hiçbir izin dosyasında yok" for one in sorted(handled - allowed)]
print("\n".join(bad) or f"{len(called)} komutun izni tamam")
sys.exit(bool(bad))
