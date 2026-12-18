import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'dist');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8' };
await fs.access(path.join(root, 'index.html'));
let port = Number(process.env.PORT || 4173);
const server = http.createServer(async (req, res) => {
  try {
    const name = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    const target = path.resolve(root, `.${name === '/' ? '/index.html' : name}`);
    if (!target.startsWith(`${root}${path.sep}`)) { res.writeHead(403); res.end('Forbidden'); return; }
    const data = await fs.readFile(target); res.writeHead(200, { 'Content-Type': types[path.extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(data);
  } catch { res.writeHead(404); res.end('Not found'); }
});
server.on('error', error => { if (error.code === 'EADDRINUSE') { port++; server.listen(port, '127.0.0.1'); } else { console.error(error); process.exitCode = 1; } });
server.listen(port, '127.0.0.1', () => console.log(`TradeBridge http://127.0.0.1:${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close());
