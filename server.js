// SPK Premium Server — Express.js
// Speichert Premium-Status pro User-ID
// Activator → POST /activate → User Extension checkt → GET /status/:id

const http = require('http');

const ACTIVATOR_SECRET = 'SPK_OWNER_SECRET_2026'; // ändern!
const PORT = process.env.PORT || 3000;

// In-memory store: userId → { isPremium, expiresAt, durLabel, activatedAt }
const premiumStore = new Map();

function isExpired(entry) {
  if (!entry) return true;
  if (entry.expiresAt === -1) return false; // unlimited
  return Date.now() > entry.expiresAt;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json',
};

function send(res, status, data) {
  res.writeHead(status, CORS_HEADERS);
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  return new Promise(resolve => {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try { resolve(JSON.parse(body)); } catch { resolve({}); }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost`);
  const path = url.pathname;

  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  // ── GET /status/:userId ──
  // Extension calls this to check if user has premium
  if (req.method === 'GET' && path.startsWith('/status/')) {
    const userId = decodeURIComponent(path.slice(8)).toUpperCase();
    const entry  = premiumStore.get(userId);

    if (!entry || isExpired(entry)) {
      return send(res, 200, { isPremium: false, userId });
    }

    return send(res, 200, {
      isPremium:  true,
      isUnlimited: entry.expiresAt === -1,
      expiresAt:  entry.expiresAt,
      durLabel:   entry.durLabel,
      userId,
    });
  }

  // ── POST /activate ──
  // Activator calls this to grant/revoke premium
  if (req.method === 'POST' && path === '/activate') {
    const body = await readBody(req);
    const { userId, role, expiresAt, durLabel, secret } = body;

    if (secret !== ACTIVATOR_SECRET) {
      return send(res, 403, { ok: false, reason: 'Falsches Secret' });
    }
    if (!userId || !userId.startsWith('SPK-')) {
      return send(res, 400, { ok: false, reason: 'Ungültige User-ID' });
    }

    if (role === 'free') {
      premiumStore.delete(userId.toUpperCase());
      console.log(`✗ Revoked: ${userId}`);
      return send(res, 200, { ok: true, action: 'revoked', userId });
    }

    premiumStore.set(userId.toUpperCase(), {
      isPremium:  true,
      expiresAt:  expiresAt ?? -1,
      durLabel:   durLabel  || 'Unlimited',
      activatedAt: Date.now(),
    });

    console.log(`✓ Activated: ${userId} — ${durLabel} (expires: ${expiresAt === -1 ? 'never' : new Date(expiresAt).toISOString()})`);
    return send(res, 200, { ok: true, action: 'activated', userId, durLabel });
  }

  // ── GET /list ── (owner only)
  if (req.method === 'GET' && path === '/list') {
    const secret = url.searchParams.get('secret');
    if (secret !== ACTIVATOR_SECRET) return send(res, 403, { ok: false });

    const list = [];
    for (const [id, entry] of premiumStore.entries()) {
      list.push({ userId: id, ...entry, expired: isExpired(entry) });
    }
    return send(res, 200, { ok: true, count: list.length, users: list });
  }

  // ── GET /health ──
  if (path === '/health' || path === '/') {
    return send(res, 200, { ok: true, users: premiumStore.size, uptime: process.uptime() });
  }

  send(res, 404, { error: 'Not found' });
});

server.listen(PORT, () => {
  console.log(`SPK Premium Server running on port ${PORT}`);
  console.log(`Health: http://localhost:${PORT}/health`);
});
