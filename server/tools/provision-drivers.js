/* Creates (or links) the two driver accounts of the fleet and binds each to its bus:
 *     Saim Bilal  -> GBA895      username saim.bilal
 *     Atif Nawaz  -> GTG70       username atif.nawaz
 * Run once on the server after the database is set up:    cd server && npm run provision-drivers
 * A random password is generated for each NEW account and printed once (it is stored only as a bcrypt hash).
 * Existing accounts keep their password; use  --reset  to issue new passwords (or Admin > Buses & drivers > Reset password).
 * Nothing secret is stored in the repository. */
'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { createPool } = require('../lib/db');
const { migrate } = require('../lib/migrate');
const { FLEET, intlPhone } = require('../lib/fleet');

const pw = () => { const A = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'; let o = ''; for (let i = 0; i < 12; i++) o += A[crypto.randomInt(A.length)]; return o; };

async function provision(db, { reset = false, log = console.log } = {}) {
  const out = [];
  for (const f of FLEET) {
    const [[bus]] = await db.query('SELECT id,driver_id FROM buses WHERE bus_number=?', [f.busNumber]);
    if (!bus) throw new Error('Bus ' + f.busNumber + ' is missing: run "npm run migrate" first.');
    const d = f.driver, phone = intlPhone(d.phone);
    let [[u]] = await db.query('SELECT id,role,username FROM users WHERE username=?', [d.username]);
    let password = null;
    if (u && u.role !== 'driver') throw new Error('Username ' + d.username + ' belongs to a ' + u.role + ' account.');
    if (!u) {
      password = pw();
      const [ins] = await db.query("INSERT INTO users (username,password_hash,name,phone,email,role,status) VALUES (?,?,?,?,'','driver','approved')",
        [d.username, await bcrypt.hash(password, 10), d.name, phone]);
      u = { id: ins.insertId, username: d.username };
    } else if (reset) {
      password = pw();
      await db.query('UPDATE users SET password_hash=?, status=\'approved\' WHERE id=?', [await bcrypt.hash(password, 10), u.id]);
    }
    /* one bus per driver, one driver per bus */
    await db.query('UPDATE buses SET driver_id=NULL WHERE driver_id=? AND id<>?', [u.id, bus.id]);
    await db.query('UPDATE buses SET driver_id=?, driver_name=?, driver_phone=? WHERE id=?', [u.id, d.name, d.phone, bus.id]);
    out.push({ bus: f.busNumber, name: d.name, username: d.username, password });
    log(f.busNumber.padEnd(8), d.name.padEnd(12), 'username:', d.username.padEnd(12), password ? 'password: ' + password : '(existing account, password unchanged)');
  }
  return out;
}

module.exports = { provision };

if (require.main === module) {
  const db = createPool();
  migrate(db, () => {}).then(() => provision(db, { reset: process.argv.includes('--reset') }))
    .then(r => { if (r.some(x => x.password)) console.log('\nGive each driver their password privately. It is not shown again (only a hash is stored).'); return db.end(); })
    .catch(e => { console.error('Provisioning failed:', e.message); process.exit(1); });
}
