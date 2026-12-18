/* Prints a new Web Push (VAPID) private key for the VAPID_PRIVATE_JWK setting.  Run: npm run vapid
   Use the SAME value everywhere the API runs (Vercel and/or the VPS); changing it later invalidates saved phone subscriptions. */
'use strict';
const crypto = require('crypto');
console.log(JSON.stringify(crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' })));
