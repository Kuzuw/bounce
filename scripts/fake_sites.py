"""SoundCloud ve YouTube'un yerine geçen küçük sunucu: gerçek hesaba hiçbir şey gitmeden denenir.

Kuralları gerçek sitelerinki gibidir: PKCE doğrulanır, yenileme anahtarı bir kez kullanılır,
ses adresi imzalı başka adrese yönlenir, YouTube yüklemesi yarıda kesilip sürdürülür.
"""

import base64
import hashlib
import json
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

SOUNDS = Path(__file__).with_name("deneme")
SONG = {"kind": "track", "urn": "soundcloud:tracks:7", "title": "Deneme şarkısı", "duration": 16000, "key_signature": "Fm", "playback_count": 1234,
        "favoritings_count": 5, "permalink_url": "https://soundcloud.com/a/b", "access": "playable", "user": {"urn": "soundcloud:users:1", "username": "Kuzu"}}


class Sites:
    def __init__(self):
        self.seen, self.problems = [], []
        self.challenge, self.refresh, self.expire = {}, {}, True
        self.setup, self.broken = b"", False
        self.upload, self.video, self.cuts, self.thumbnail, self.about = None, b"", 1, 0, None
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), type("Kapi", (Door,), {"sites": self}))
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()


class Door(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    sites: Sites

    def log_message(self, *_):
        pass

    def say(self, code, body=None, **headers):
        data = body if isinstance(body, bytes) else b"" if body is None else json.dumps(body).encode()
        self.send_response(code)
        for name, value in headers.items():
            self.send_header(name.replace("_", "-"), value)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        return self.rfile.read(int(self.headers.get("Content-Length") or 0))

    def handle_any(self):
        sites, url = self.sites, urlsplit(self.path)
        _, host, *rest = url.path.split("/")
        path, query = "/" + "/".join(rest), {name: value[0] for name, value in parse_qs(url.query).items()}
        here = f"http://127.0.0.1:{sites.port}"
        sites.seen.append(f"{self.command} {host}{path}")
        allowed = self.headers.get("Authorization", "")

        if path in ("/authorize", "/o/oauth2/v2/auth"):
            sites.challenge[host] = query["code_challenge"]
            if query.get("code_challenge_method") != "S256" or not query["redirect_uri"].startswith("http://127.0.0.1:"):
                sites.problems.append(f"yetki isteği: {query}")
            return self.say(302, Location=f"{query['redirect_uri']}?code=izin&state={query['state']}")
        if path in ("/oauth/token", "/token"):
            form = {name: value[0] for name, value in parse_qs(self.body().decode()).items()}
            place = "sc" if path == "/oauth/token" else "yt"
            if form["grant_type"] == "authorization_code":
                proof = base64.urlsafe_b64encode(hashlib.sha256(form["code_verifier"].encode()).digest()).rstrip(b"=").decode()
                if proof not in sites.challenge.values() or form["client_secret"] != "gizli&=+%":
                    return self.say(400, {"error": "invalid_grant"})
            elif form["refresh_token"] != sites.refresh.get(place):
                sites.problems.append("yenileme anahtarı ikinci kez kullanıldı")
                return self.say(400, {"error": "invalid_grant"})
            turn = int((sites.refresh.get(place) or "0-0").split("-")[1]) + 1
            sites.refresh[place] = f"yenile-{turn}"
            return self.say(200, {"access_token": f"{place}-giris-{turn}", "refresh_token": sites.refresh[place], "expires_in": 3600})

        if host == "api.github.com":
            if allowed:
                sites.problems.append("GitHub’a kimlik gitti")
            if path.endswith("/releases/latest"):
                digest = "sha256:" + hashlib.sha256(sites.setup).hexdigest()
                return self.say(200, {"tag_name": "v9.9.9", "body": "- Deneme sürümü", "assets": [
                    {"name": "Bounce_9.9.9_x64-setup.exe", "url": f"{here}/api.github.com{path[:-7]}/assets/1", "size": len(sites.setup), "digest": digest}]})
            if path.endswith("/assets/1") and self.headers.get("Accept") == "application/octet-stream":
                return self.say(302, Location=f"{here}/release-assets.githubusercontent.com/dosya")
            return self.say(404)
        if host == "release-assets.githubusercontent.com":
            if allowed:
                sites.problems.append("dosya sunucusuna kimlik gitti")
            return self.say(200, sites.setup[:-1] + b"?" if sites.broken else sites.setup)

        if host == "api.soundcloud.com":
            wanted = f"OAuth sc-giris-{sites.refresh.get('sc', '0-0').split('-')[1]}"
            # İlk istekten sonra anahtar bir kez geçersiz sayılır: Bounce kendisi yenilemeli.
            if allowed != wanted or (path == "/me/tracks" and sites.expire):
                sites.expire = sites.expire and path != "/me/tracks"
                self.body()
                return self.say(401, {"message": "invalid token"})
            if path == "/me":
                return self.say(200, {"username": "Kuzu Şarkı", "avatar_url": "", "permalink_url": "https://soundcloud.com/kuzu"})
            if path == "/me/tracks" or path == "/me/feed/tracks":
                return self.say(200, {"collection": [SONG], "next_href": None})
            if path.endswith("/streams"):
                return self.say(200, {"hls_aac_160_url": f"{here}/api.soundcloud.com/ses", "preview_mp3_128_url": None})
            if path == "/ses":
                return self.say(302, Location=f"{here}/media.sndcdn.com/list.m3u8")
            if path == "/tracks" and self.command == "POST":
                sites.upload = self.body()
                return self.say(201, {"urn": "soundcloud:tracks:9", "permalink_url": "https://soundcloud.com/kuzu/yeni"})
            self.body()
            return self.say(200, {"collection": []})
        if host == "media.sndcdn.com":
            if allowed:
                sites.problems.append("giriş anahtarı ses sunucusuna gitti")
            file = SOUNDS / Path(path).name
            return self.say(200, file.read_bytes()) if file.is_file() else self.say(404)

        if path == "/youtube/v3/channels":
            return self.say(200, {"items": [{"id": "UCdeneme", "snippet": {"title": "Kuzu Beats", "thumbnails": {}}}]})
        if path == "/upload/youtube/v3/videos" and self.command == "POST":
            sites.about = json.loads(self.body())
            sites.size = int(self.headers["X-Upload-Content-Length"])
            return self.say(200, Location=f"{here}/www.googleapis.com/yukle/1")
        if path == "/yukle/1":
            span = re.match(r"bytes (\*|\d+-\d+)/(\d+)", self.headers.get("Content-Range") or "")
            if span and span[1] == "*":
                return self.say(308, Range=f"bytes=0-{len(sites.video) - 1}")
            start = int(span[1].split("-")[0]) if span else 0
            if start != len(sites.video):
                sites.problems.append(f"yanlış yerden sürdü: {start}, beklenen {len(sites.video)}")
            length = int(self.headers["Content-Length"])
            if sites.cuts:
                sites.cuts -= 1
                sites.video += self.rfile.read(length // 3)
                self.close_connection = True
                return self.connection.close()
            while length > 0 and (part := self.rfile.read(min(length, 1 << 20))):
                sites.video += part
                length -= len(part)
            # Denetimden geçmemiş anahtar: YouTube gizliye kilitler.
            return self.say(200, {"id": "deneme123", "status": {"privacyStatus": "private"}})
        if path == "/upload/youtube/v3/thumbnails/set":
            sites.thumbnail = len(self.body())
            return self.say(200, {})
        self.body()
        self.say(404)

    do_GET = do_POST = do_PUT = do_DELETE = handle_any
