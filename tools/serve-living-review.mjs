import http from 'node:http';
import path from 'node:path';
import { stat, readFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream';
// pipeline closes the response when a file cannot be read, instead of crashing the server.
const sendFile = (file, res, options) => pipeline(createReadStream(file, options), res, () => {});
const root = path.resolve(process.env.STRIKE_REVIEW_ROOT || '../../work/living-arenas'),
  types = {
    '.html': 'text/html; charset=utf-8',
    '.json': 'application/json',
    '.png': 'image/png',
    '.webm': 'video/webm',
    '.mp4': 'video/mp4',
  };
http
  .createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405).end();
        return;
      }
      const name = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname),
        file = path.resolve(root, '.' + (name === '/' ? '/review.html' : name)),
        ext = path.extname(file);
      if (!file.startsWith(root + path.sep) || !types[ext]) {
        res.writeHead(404).end();
        return;
      }
      const s = await stat(file);
      if (!s.isFile()) {
        res.writeHead(404).end();
        return;
      }
      res.setHeader('Content-Type', types[ext]);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Accept-Ranges', 'bytes');
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
      if (range) {
        const start = Number(range[1]),
          end = Math.min(s.size - 1, range[2] ? Number(range[2]) : s.size - 1);
        if (start > end) {
          res.writeHead(416).end();
          return;
        }
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${s.size}`,
          'Content-Length': end - start + 1,
        });
        sendFile(file, res, { start, end });
      } else {
        res.writeHead(200, { 'Content-Length': s.size });
        if (req.method === 'HEAD') res.end();
        else sendFile(file, res);
      }
    } catch {
      res.writeHead(404).end();
    }
  })
  .listen(Number(process.env.STRIKE_REVIEW_PORT || 4176), '127.0.0.1', () =>
    console.log(
      'Local review: http://127.0.0.1:' + Number(process.env.STRIKE_REVIEW_PORT || 4176) + '/',
    ),
  );
