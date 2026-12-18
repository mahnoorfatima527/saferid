/* Vercel build step: copies ONLY the public website (pages, css, js, assets) into dist/, which is what Vercel serves.
 * The server source, SQL, docs and tests are never published as static files. Run: npm run build */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'dist');
const PAGES = ['index.html', 'signup.html', 'about.html', 'student.html', 'driver.html', 'admin.html'];
const DIRS = ['css', 'js', 'assets'];
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const p of PAGES) fs.copyFileSync(path.join(ROOT, p), path.join(OUT, p));
for (const d of DIRS) fs.cpSync(path.join(ROOT, d), path.join(OUT, d), { recursive: true });
const count = d => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(path.join(d, e.name)) : 1), 0);
console.log('dist/ ready:', count(OUT), 'files (pages, css, js, assets only)');
