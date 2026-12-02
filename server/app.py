#!/usr/bin/env python3
"""Статика игры и таблица рекордов. Тот же контракт, что у server/index.mjs."""

import json
import os
import re
import secrets
from threading import Lock
import sqlite3
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

PORT = int(os.environ.get("PORT", "8787"))
STATIC_DIR = Path(os.environ["STATIC_DIR"]).resolve() if os.environ.get("STATIC_DIR") else None
DB_PATH = Path(os.environ.get("DB_PATH", Path(__file__).with_name("scores.db")))
DB_PATH.parent.mkdir(parents=True, exist_ok=True)

db = sqlite3.connect(DB_PATH, check_same_thread=False)
db.row_factory = sqlite3.Row
db.execute("PRAGMA journal_mode = WAL")
db.execute(
    """
    CREATE TABLE IF NOT EXISTS scores (
      name_key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      score INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    )
    """
)
db.commit()

HITS = {}
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
}


def clean_name(value):
    if not isinstance(value, str):
        return None
    name = " ".join(value.split())
    if not name or len(name) > 20 or not name[0].isalnum():
        return None
    if any(not (char.isalnum() or char in " ._-") for char in name):
        return None
    return name


def clean_score(value):
    if isinstance(value, bool) or not isinstance(value, int):
        return None
    if value < 0 or value > 1_000_000:
        return None
    return value


def allow_post(ip):
    now = time.time()
    bucket = HITS.get(ip)
    if bucket is None or bucket["reset"] <= now:
        HITS[ip] = {"count": 1, "reset": now + 60}
        return True
    bucket["count"] += 1
    return bucket["count"] <= 30


def rank_of(score):
    row = db.execute("SELECT COUNT(*) AS better FROM scores WHERE score > ?", (score,)).fetchone()
    return int(row["better"]) + 1


def save_score(name, score):
    key = name.casefold()
    now = datetime.now(timezone.utc).isoformat()
    existing = db.execute("SELECT name, score FROM scores WHERE name_key = ?", (key,)).fetchone()
    improved = False
    best = score
    stored = name
    if existing is None:
        db.execute(
            "INSERT INTO scores (name_key, name, score, updated_at) VALUES (?, ?, ?, ?)",
            (key, name, score, now),
        )
        improved = True
    elif score > existing["score"]:
        db.execute(
            "UPDATE scores SET name = ?, score = ?, updated_at = ? WHERE name_key = ?",
            (name, score, now, key),
        )
        improved = True
    else:
        best = existing["score"]
        stored = existing["name"]
    db.commit()
    return {
        "rank": rank_of(best),
        "name": stored,
        "score": best,
        "submitted": score,
        "improved": improved,
    }


def leaderboard():
    rows = db.execute(
        "SELECT name, score FROM scores ORDER BY score DESC, updated_at ASC LIMIT 20"
    ).fetchall()
    return [{"rank": rank_of(row["score"]), "name": row["name"], "score": row["score"]} for row in rows]


# Rooms live for the duration of a party. Each turn has one owner and one revision.
rooms = {}
room_lock = Lock()
role_ids = {"sidorov", "stukalov", "skachkov", "chernyshev", "samsonov", "strunnikova", "tikhonova", "secret"}


def valid_progress(p, lower, upper):
    if not isinstance(p, dict):
        return False

    def number(key, lo, hi, integer=False):
        v = p.get(key)
        return type(v) in ((int,) if integer else (int, float)) and lo <= v <= hi

    return (number("distance", lower, upper) and number("bossDistance", 0, 3, True)
            and number("cleanRunTime", 0, 12) and type(p.get("charged")) is bool
            and number("nextPickup", p["distance"] - 2, p["distance"] + 852)
            and all(number(key, 0, 10000000, True) for key in
                    ("coinCount", "completedTasks", "failedTasks", "delegated", "selfDelegated"))
            and (p.get("lastDelegated") is None or isinstance(p["lastDelegated"], str)
                 and len(p["lastDelegated"]) <= 40))


def relay(data, token):
    if not re.fullmatch(r"[a-f0-9]{32}", token):
        return 400, {"error": "Откройте комнату заново."}
    op = data.get("action")
    code = data.get("code", "")
    now = time.monotonic()
    with room_lock:
        for old in [key for key, room in rooms.items() if now - room["seen"] > 14400]:
            del rooms[old]
        if op == "create":
            code = next((k for k, r in rooms.items() if token in r["members"]), None)
            if code is None:
                if len(rooms) >= 500 or data.get("role") not in role_ids:
                    return 400, {"error": "Не удалось создать комнату."}
                code = secrets.token_hex(3).upper()
                while code in rooms:
                    code = secrets.token_hex(3).upper()
                rooms[code] = {"members": {token: data["role"]}, "turn": 0, "phase": "lobby",
                               "progress": None, "revision": 0, "reason": None, "seen": now}
        r = rooms.get(code)
        if not r:
            return 404, {"error": "Комната закрыта или код неверен."}
        members = r["members"]
        if op == "join" and token not in members:
            if r["phase"] != "lobby" or len(members) >= 8 or data.get("role") not in role_ids:
                return 409, {"error": "Войти можно до старта, максимум восемь игроков."}
            members[token] = data["role"]
        if token not in members:
            return 403, {"error": "Сначала войдите в комнату."}
        me = list(members).index(token)
        if op in ("start", "accept", "pass", "finish", "leave"):
            # A repeated request after a lost response just reads the newer state.
            if op == "leave" or data.get("revision") == r["revision"]:
                phase = r["phase"]
                if op == "leave":
                    if phase == "lobby" and len(members) > 1:
                        del members[token]
                        return 200, {}
                    r["phase"] = "closed"
                elif op == "start" and me == 0 and phase == "lobby" and len(members) >= 2:
                    r["phase"] = "ready"
                elif op == "accept" and me == r["turn"] and phase == "ready":
                    r["phase"] = "running"
                elif op in ("pass", "finish") and me == r["turn"] and phase == "running":
                    lower = (r["progress"] or {}).get("distance", 0)
                    target = (int(lower // 500) + 1) * 500
                    p = data.get("progress")
                    if not valid_progress(p, target if op == "pass" else lower, target + 3):
                        return 400, {"error": "Неверная отметка передачи."}
                    if op == "pass":
                        r["turn"] = (me + 1) % len(members)
                        r["phase"] = "ready"
                    else:
                        reason = data.get("reason")
                        if not isinstance(reason, str) or len(reason) > 80:
                            return 400, {"error": "Неверный результат."}
                        r["reason"] = reason
                        r["phase"] = "finished"
                    r["progress"] = p
                else:
                    return 409, {"error": "Сейчас другой этап эстафеты."}
                r["revision"] += 1
        r["seen"] = now
        return 200, {**{k: r[k] for k in ("phase", "turn", "revision", "progress", "reason")},
                     "me": me, "roles": list(members.values()), "code": code}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        return

    def send_json(self, status, body):
        payload = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("cache-control", "no-store")
        self.send_header("content-length", str(len(payload)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(payload)

    def do_GET(self):
        self.route()

    def do_HEAD(self):
        self.route()

    def do_POST(self):
        self.route()

    def route(self):
        path = urlparse(self.path).path
        try:
            if path == "/api/relay" and self.command == "POST":
                length = int(self.headers.get("content-length", "0"))
                if not 0 < length <= 4096:
                    self.send_json(400, {"error": "Некорректный запрос"})
                    return
                data = json.loads(self.rfile.read(length))
                status, result = relay(data, self.headers.get("X-Player", ""))
                self.send_json(status, result)
                return
            if path == "/api/leaderboard" and self.command == "GET":
                self.send_json(200, {"entries": leaderboard()})
                return
            if path == "/api/leaderboard" and self.command == "POST":
                ip = self.client_address[0]
                if not allow_post(ip):
                    self.send_json(429, {"error": "Слишком много записей. Попробуйте через минуту."})
                    return
                length = int(self.headers.get("content-length", "0"))
                if length > 1024:
                    self.send_json(400, {"error": "Некорректный запрос"})
                    return
                payload = json.loads(self.rfile.read(length) or b"{}")
                name = clean_name(payload.get("name"))
                score = clean_score(payload.get("score"))
                if name is None or score is None:
                    self.send_json(400, {"error": "Имя — до 20 букв или цифр, счёт должен быть целым числом."})
                    return
                self.send_json(200, save_score(name, score))
                return
            if self.command in ("GET", "HEAD"):
                self.serve_static()
                return
            self.send_json(404, {"error": "Не найдено"})
        except Exception:
            if not self.wfile.closed:
                self.send_json(400, {"error": "Некорректный запрос"})

    def serve_static(self):
        if STATIC_DIR is None:
            self.send_json(404, {"error": "Не найдено"})
            return
        requested = unquote(urlparse(self.path).path)
        candidate = (STATIC_DIR / requested.lstrip("/")).resolve()
        inside = candidate == STATIC_DIR or STATIC_DIR in candidate.parents
        target = candidate if inside and candidate.is_file() else STATIC_DIR / "index.html"
        if not target.is_file():
            self.send_json(404, {"error": "Не найдено"})
            return
        body = target.read_bytes()
        asset = "assets" in target.parts
        self.send_response(200)
        self.send_header("content-type", TYPES.get(target.suffix, "application/octet-stream"))
        self.send_header("content-length", str(len(body)))
        self.send_header("cache-control", "public, max-age=2592000, immutable" if asset else "no-cache")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"leaderboard listening on {PORT}", flush=True)
    server.serve_forever()
