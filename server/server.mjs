import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_DIR = path.resolve(__dirname, '../web');
const PORT = parseInt(process.env.PORT || '8000', 10);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_ROOT = path.resolve(process.env.ENGRAVING_DATA_DIR || process.env.DATA_ROOT || '/data');
const APP_VERSION = '0.2.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && urlPath === '/api/health') {
    return sendJson(res, 200, {
      status: 'ok',
      app: 'engraving-plotter-studio',
      version: APP_VERSION,
      data_root: DATA_ROOT,
      workflows: 4
    });
  }

  if (req.method === 'POST' && urlPath === '/api/save-export') {
    try {
      const body = await readJsonBody(req);
      const rawName = String(body.filename || 'engraving.svg');
      const safeName = path.basename(rawName).replace(/[^a-zA-Z0-9._-]+/g, '_');
      const finalName = safeName.endsWith('.svg') ? safeName : `${safeName}.svg`;
      const svgText = String(body.svg || '');
      if (!svgText.includes('<svg')) {
        return sendJson(res, 400, { error: 'Invalid SVG content' });
      }
      const exportDir = path.join(DATA_ROOT, 'exports');
      fs.mkdirSync(exportDir, { recursive: true });
      const targetPath = path.join(exportDir, finalName);
      fs.writeFileSync(targetPath, svgText, 'utf8');
      return sendJson(res, 200, {
        status: 'saved',
        filename: finalName,
        saved_path: targetPath,
        bytes: Buffer.byteLength(svgText, 'utf8')
      });
    } catch (err) {
      return sendJson(res, 500, { error: err.message || 'Failed to save SVG' });
    }
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end('Method Not Allowed');
  }

  // Static file serving from web/
  const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const resolved = path.resolve(WEB_DIR, relPath);
  if (!resolved.startsWith(WEB_DIR + path.sep) && resolved !== WEB_DIR) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.stat(resolved, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404);
      return res.end('Not Found');
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(resolved).pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Engraving Plotter Studio v${APP_VERSION} listening on http://${HOST}:${PORT}`);
  console.log(`External DATA_ROOT: ${DATA_ROOT}`);
});
