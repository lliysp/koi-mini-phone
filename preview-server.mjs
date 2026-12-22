// 尺素小手机 · 本地预览服务（仅用于看 preview.html；不参与酒馆扩展运行）
// 用法：node preview-server.mjs [端口]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.argv[2] || process.env.PORT || 8132);
const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
};

const server = http.createServer((req, res) => {
    try {
        const pathname = decodeURIComponent(new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`).pathname);
        const target = path.resolve(ROOT, `.${pathname === '/' ? '/preview.html' : pathname}`);
        if (!target.startsWith(ROOT + path.sep) && target !== ROOT) {
            res.writeHead(403);
            res.end('forbidden');
            return;
        }
        if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('not found');
            return;
        }
        res.writeHead(200, {
            'Content-Type': TYPES[path.extname(target).toLowerCase()] || 'application/octet-stream',
            'Cache-Control': 'no-store',
        });
        fs.createReadStream(target).pipe(res);
    } catch (error) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(String(error && error.stack || error));
    }
});

server.listen(PORT, '127.0.0.1', () => {
    console.log(`尺素小手机预览：http://127.0.0.1:${PORT}/preview.html`);
    console.log('Ctrl+C 结束');
});
