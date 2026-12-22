/**
 * Folio Local Development & Market-Data Proxy Server
 * Zero-dependency Node.js server: serves static frontend + /api/market-data endpoints.
 * Usage: node server/index.mjs (or npm start)
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMarketDataService } from './market-data-core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json'
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-finnhub-key'
};

const marketService = createMarketDataService();

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 256 * 1024) throw new Error('Request body too large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON body');
  }
}

function sendJson(res, status, data, cacheSeconds = 0) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    ...CORS_HEADERS
  };
  if (cacheSeconds > 0 && status === 200) {
    headers['Cache-Control'] = `public, max-age=${cacheSeconds}`;
  } else {
    headers['Cache-Control'] = 'no-store';
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(data));
}

async function serveStatic(res, pathname) {
  let relPath = pathname === '/' ? '/index.html' : pathname;
  try {
    relPath = decodeURIComponent(relPath);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('Bad Request');
    return;
  }

  const resolved = path.resolve(ROOT_DIR, '.' + relPath);
  if (!resolved.startsWith(ROOT_DIR + path.sep) && resolved !== path.join(ROOT_DIR, 'index.html')) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }

  // Only allow serving safe static web assets
  const ext = path.extname(resolved).toLowerCase();
  if (!MIME_TYPES[ext]) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
    return;
  }

  try {
    const content = await fs.readFile(resolved);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext],
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
    });
    res.end(content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS);
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    // API Routes: /api/market-data or /api/quotes, /api/history, /api/search, /api/treasury, /api/health
    if (pathname.startsWith('/api/')) {
      const routeMap = {
        '/api/market-data': url.searchParams.get('action') || 'health',
        '/api/quotes': 'quotes',
        '/api/history': 'history',
        '/api/search': 'search',
        '/api/treasury': 'treasury',
        '/api/health': 'health'
      };

      const action = routeMap[pathname];
      if (!action) {
        sendJson(res, 404, { error: `Unknown endpoint: ${pathname}` });
        return;
      }

      const params = Object.fromEntries(url.searchParams.entries());
      const body = req.method === 'POST' ? await readJsonBody(req) : null;
      const normalizedHeaders = {};
      for (const [k, v] of Object.entries(req.headers)) {
        normalizedHeaders[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
      }

      const result = await marketService.handleRequest({
        action: body?.action || action,
        params,
        body,
        env: process.env,
        headers: normalizedHeaders
      });

      const cacheSec = action === 'quotes' ? 20 : action === 'history' ? 300 : 0;
      sendJson(res, result.status, result.data, cacheSec);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain' });
      res.end('Method Not Allowed');
      return;
    }

    await serveStatic(res, pathname);
  } catch (err) {
    console.error('[server] request error:', err);
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Folio server listening at http://localhost:${PORT}`);
  console.log(`Market-data proxy endpoint: http://localhost:${PORT}/api/market-data`);
});
