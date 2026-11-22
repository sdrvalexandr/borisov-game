import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const port = Number(process.env.PORT || 8787);
const staticDir = process.env.STATIC_DIR ? resolve(process.env.STATIC_DIR) : null;
const dbPath = process.env.DB_PATH || join(dirname(fileURLToPath(import.meta.url)), 'scores.db');

mkdirSync(dirname(dbPath), { recursive: true });
const db = new DatabaseSync(dbPath);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS scores (
    name_key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    score INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

const selectPlayer = db.prepare('SELECT name, score FROM scores WHERE name_key = ?');
const insertPlayer = db.prepare('INSERT INTO scores (name_key, name, score, updated_at) VALUES (?, ?, ?, ?)');
const updatePlayer = db.prepare('UPDATE scores SET name = ?, score = ?, updated_at = ? WHERE name_key = ?');
const selectRank = db.prepare('SELECT COUNT(*) AS better FROM scores WHERE score > ?');
const selectTop = db.prepare(`
  SELECT name, score
  FROM scores
  ORDER BY score DESC, updated_at ASC
  LIMIT 20
`);

const hits = new Map();

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function sendJson(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  });
  response.end(payload);
}

function cleanName(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/\s+/g, ' ');
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,19}$/u.test(name)) return null;
  return name;
}

function cleanScore(value) {
  if (!Number.isInteger(value) || value < 0 || value > 1_000_000) return null;
  return value;
}

function allowPost(ip) {
  const now = Date.now();
  const bucket = hits.get(ip);
  if (!bucket || bucket.reset <= now) {
    hits.set(ip, { count: 1, reset: now + 60_000 });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= 30;
}

function rankOf(score) {
  return Number(selectRank.get(score).better) + 1;
}

function saveScore(name, score) {
  const key = name.toLocaleLowerCase('ru-RU');
  const now = new Date().toISOString();
  const existing = selectPlayer.get(key);
  let improved = false;
  let best = score;
  let storedName = name;
  if (!existing) {
    insertPlayer.run(key, name, score, now);
    improved = true;
  } else if (score > existing.score) {
    updatePlayer.run(name, score, now, key);
    improved = true;
  } else {
    best = existing.score;
    storedName = existing.name;
  }
  return { rank: rankOf(best), name: storedName, score: best, submitted: score, improved };
}

function readBody(request) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1024) {
        reject(new Error('too-large'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function leaderboard() {
  return selectTop.all().map((entry) => ({
    rank: rankOf(entry.score),
    name: entry.name,
    score: entry.score,
  }));
}

function serveStatic(request, response) {
  if (!staticDir) {
    sendJson(response, 404, { error: 'Не найдено' });
    return;
  }
  const url = new URL(request.url, 'http://localhost');
  const requested = decodeURIComponent(url.pathname);
  const filePath = resolve(staticDir, `.${requested}`);
  const inside = filePath === staticDir || filePath.startsWith(`${staticDir}/`);
  const file = inside && existsSync(filePath) && statSync(filePath).isFile() ? filePath : join(staticDir, 'index.html');
  if (!existsSync(file)) {
    sendJson(response, 404, { error: 'Не найдено' });
    return;
  }
  const asset = file.includes(`${staticDir}/assets/`);
  response.writeHead(request.method === 'HEAD' ? 200 : 200, {
    'content-type': types[extname(file)] || 'application/octet-stream',
    'cache-control': asset ? 'public, max-age=2592000, immutable' : 'no-cache',
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  createReadStream(file).pipe(response);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url || '/', 'http://localhost');
  try {
    if (url.pathname === '/api/leaderboard' && request.method === 'GET') {
      sendJson(response, 200, { entries: leaderboard() });
      return;
    }
    if (url.pathname === '/api/leaderboard' && request.method === 'POST') {
      const ip = request.socket.remoteAddress || 'local';
      if (!allowPost(ip)) {
        sendJson(response, 429, { error: 'Слишком много записей. Попробуйте через минуту.' });
        return;
      }
      const raw = await readBody(request);
      const payload = JSON.parse(raw);
      const name = cleanName(payload.name);
      const score = cleanScore(payload.score);
      if (!name || score === null) {
        sendJson(response, 400, { error: 'Имя — до 20 букв или цифр, счёт должен быть целым числом.' });
        return;
      }
      sendJson(response, 200, saveScore(name, score));
      return;
    }
    if (request.method === 'GET' || request.method === 'HEAD') {
      serveStatic(request, response);
      return;
    }
    sendJson(response, 404, { error: 'Не найдено' });
  } catch {
    if (!response.headersSent) sendJson(response, 400, { error: 'Некорректный запрос' });
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`leaderboard listening on ${port}`);
});
