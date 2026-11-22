#!/usr/bin/env python3
"""Статика игры и таблица рекордов. Тот же контракт, что у server/index.mjs."""

import json
import os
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
