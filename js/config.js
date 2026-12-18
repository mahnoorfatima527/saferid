/* Where the website finds the SafeRide API.
   - Website and API on the same address (Vercel with the API function, or "npm start" serving the pages): leave
     SAFERIDE_PRODUCTION_API empty. This is the default and needs no change.
   - Website on Vercel, API on a different https address (your VPS): put that address between the quotes, with no
     slash at the end, e.g.  var SAFERIDE_PRODUCTION_API = 'https://api.saferide.example.com';
   - Local development with VS Code Live Server (port 5500-5510) or Vite (5173): the pages use the API on port 3000.
     Any other local port is treated as the API server itself (same origin). */
var SAFERIDE_PRODUCTION_API = '';

(function () {
  var h = location.hostname, p = location.port;
  var local = h === 'localhost' || h === '127.0.0.1';
  var devStatic = local && (/^55(0\d|10)$/.test(p) || p === '5173');
  window.SAFERIDE_API = window.SAFERIDE_API ||
    (devStatic ? location.protocol + '//' + h + ':3000' : (local ? '' : SAFERIDE_PRODUCTION_API.replace(/\/+$/, '')));
})();
