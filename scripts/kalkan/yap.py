"""EasyList ve EasyPrivacy'den Bounce Kalkan'ın kural dosyasını çıkarır.

    git clone --depth 1 https://github.com/easylist/easylist
    python scripts/kalkan/yap.py easylist src-tauri/uzantilar/kalkan

Listeler https://easylist.to, CC BY-SA 3.0. Kurallar tarayıcının kendi süzgecine (declarativeNetRequest)
çevrilir: istekler sayfaya hiç uğramadan, bilgisayarı yormadan durur. Çevrilemeyen satır atlanır.
"""

import json
import re
import sys
from collections import defaultdict
from pathlib import Path

LISTS = [
    "easylist/easylist_adservers.txt", "easylist/easylist_thirdparty.txt", "easylist/easylist_general_block.txt",
    "easylist/easylist_specific_block.txt", "easylist/easylist_allowlist.txt",
    "easyprivacy/easyprivacy_trackingservers*.txt", "easyprivacy/easyprivacy_general.txt", "easyprivacy/easyprivacy_thirdparty.txt",
    "easyprivacy/easyprivacy_allowlist.txt",
]
TYPES = {
    "script": "script", "image": "image", "stylesheet": "stylesheet", "object": "object", "xmlhttprequest": "xmlhttprequest",
    "subdocument": "sub_frame", "ping": "ping", "websocket": "websocket", "media": "media", "font": "font", "other": "other",
}
DOMAIN = re.compile(r"^\|\|([a-z0-9.-]+\.[a-z0-9-]+)\^$")
OURS = ["tauri.localhost", "montaj.localhost", "photocraft.localhost", "lightcraft.localhost", "effectcraft.localhost", "asset.localhost"]


def options(text):
    """Satırın `$` sonrası. Anlaşılmayan bir seçenek varsa None: kural yanlış genişlemesin."""
    found, yes, no = {}, [], []
    for one in filter(None, text.split(",")):
        name, _, value = one.partition("=")
        plain = name.lstrip("~")
        if plain in ("third-party", "3p"):
            found["domainType"] = "firstParty" if name[0] == "~" else "thirdParty"
        elif plain in TYPES:
            (no if name[0] == "~" else yes).append(TYPES[plain])
        elif name == "domain" and value:
            sites = value.split("|")
            if any("*" in site or "/" in site or not site.isascii() for site in sites):
                return None
            for key, part in (("initiatorDomains", [s for s in sites if s[0] != "~"]), ("excludedInitiatorDomains", [s[1:] for s in sites if s[0] == "~"])):
                if part:
                    found[key] = sorted(part)
        elif name == "match-case":
            found["isUrlFilterCaseSensitive"] = True
        else:
            return None
    if yes:
        found["resourceTypes"] = sorted(set(yes))
    elif no:
        found["excludedResourceTypes"] = sorted({*no, "main_frame"})
    return found


def read(root):
    whole, rules, skipped = defaultdict(set), [], 0
    for pattern in LISTS:
        for path in sorted(root.glob(pattern)):
            for line in path.read_text("utf-8").splitlines():
                line = line.strip()
                if not line or line[0] in "![" or re.search(r"#[@?$%]*#", line):
                    continue
                allow = line.startswith("@@")
                body, cut, tail = line.removeprefix("@@").rpartition("$")
                if not cut or re.search(r"[^a-z0-9_~=|.,*-]", tail, re.I):
                    body, tail = line.removeprefix("@@"), ""
                condition = options(tail)
                if condition is None or not body.isascii() or (len(body) > 1 and body[0] == body[-1] == "/") or body.startswith("||*") or len(body.strip("*|^")) < 3:
                    skipped += 1
                    continue
                site = DOMAIN.match(body.lower())
                if site and not allow and set(condition) <= {"domainType"}:
                    whole[condition.get("domainType", "")].add(site[1])
                    continue
                rules.append((allow, {"urlFilter": body, **condition}))
    return whole, rules, skipped


def trim(domains):
    """Üst alanı zaten listede olan alt alanlar gereksizdir."""
    return sorted(one for one in domains if not any(one.split(".", i)[-1] in domains for i in range(1, one.count(".") + 1)))


def main(root, out):
    whole, rules, skipped = read(root)
    everywhere = set(trim(whole[""]))
    made = [{"id": 1, "priority": 9, "action": {"type": "allow"}, "condition": {"initiatorDomains": OURS}}, {"id": 2, "priority": 9, "action": {"type": "allow"}, "condition": {"requestDomains": OURS}}]
    for kind, domains in whole.items():
        domains = trim(domains if not kind else {one for one in domains if not any(one.split(".", i)[-1] in everywhere for i in range(one.count(".") + 1))})
        condition = {"requestDomains": domains, **({"domainType": kind} if kind else {})}
        made.append({"id": len(made) + 1, "priority": 1, "action": {"type": "block"}, "condition": condition})
    seen = set()
    for allow, condition in rules:
        key = json.dumps([allow, condition], sort_keys=True)
        if key in seen:
            continue
        seen.add(key)
        made.append({"id": len(made) + 1, "priority": 2 if allow else 1, "action": {"type": "allow" if allow else "block"}, "condition": condition})
    (out / "kurallar.json").write_text(json.dumps(made, separators=(",", ":")), "utf-8")
    print(f"{sum(len(d) for d in whole.values())} site, {len(made)} kural, {skipped} satır atlandı, {(out / 'kurallar.json').stat().st_size / 1e6:.1f} MB")


main(Path(sys.argv[1]), Path(sys.argv[2]))
