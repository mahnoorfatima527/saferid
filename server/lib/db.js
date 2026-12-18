/* One MySQL pool, shared by the API server, the GPS TCP service and the scripts. Use DB_SSL=true for a hosted database. */
'use strict';
const fs = require('fs');
const mysql = require('mysql2/promise');
const config = require('./config');

function createPool(overrides = {}) {
  const c = Object.assign({}, config.db, overrides);
  const opts = {
    host: c.host, port: c.port, user: c.user, password: c.password, database: c.database,
    connectionLimit: c.connectionLimit, waitForConnections: true, enableKeepAlive: true,
    allowPublicKeyRetrieval: !c.ssl, supportBigNumbers: true
  };
  if (c.ssl) {
    opts.ssl = { rejectUnauthorized: c.sslRejectUnauthorized };
    if (c.sslCa) opts.ssl.ca = c.sslCa.includes('BEGIN CERTIFICATE') ? c.sslCa : fs.readFileSync(c.sslCa, 'utf8');
  }
  return mysql.createPool(opts);
}

module.exports = { createPool };
