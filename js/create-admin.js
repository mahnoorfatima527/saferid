// Make the first admin:  node create-admin.js office YourStrongPassword "Transport Office"
require('dotenv').config();
const mysql = require('mysql2/promise'), bcrypt = require('bcryptjs');
(async () => {
  const [u, p, n] = [process.argv[2], process.argv[3], process.argv[4] || 'Admin'];
  if (!u || !p || p.length < 8) { console.log('Usage: node create-admin.js <username> <password, 8+ characters> ["Full Name"]'); process.exit(1); }
  const db = await mysql.createConnection({ host: process.env.DB_HOST || 'localhost', user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', database: process.env.DB_NAME || 'saferide', allowPublicKeyRetrieval: true });
  await db.query("INSERT INTO users (username,password_hash,name,phone,email,role) VALUES (?,?,?,?,?, 'admin')", [u.toLowerCase(), await bcrypt.hash(p, 10), n, '-', '-']);
  console.log('Admin created. Sign in on the website with username "' + u.toLowerCase() + '".');
  await db.end();
})().catch(e => { console.error(e.code === 'ER_DUP_ENTRY' ? 'That username already exists.' : e.message); process.exit(1); });