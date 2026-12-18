/* Local stand-in for the Vercel deployment (for testing only): serves dist/ like Vercel's static hosting and sends /api/*
 * to the same function file Vercel runs (api/index.js). It is NOT Vercel; it checks that the function entry and the
 * static build work together.  Run after "npm run build":  PORT=3100 node scripts/vercel-local.js */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const DIST = path.join(__dirname, '..', 'dist');
const api = require('../api/index.js');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.json': 'application/json' };
http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/api' || u.startsWith('/api/')) return api(req, res);
  const f = path.join(DIST, u === '/' ? 'index.html' : u);
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end('Not found'); }
  res.setHeader('Content-Type', TYPES[path.extname(f)] || 'application/octet-stream');
  fs.createReadStream(f).pipe(res);
}).listen(+process.env.PORT || 3100, () => console.log('vercel-local on http://127.0.0.1:' + (+process.env.PORT || 3100)));
