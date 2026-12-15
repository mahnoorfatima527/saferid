/* SafeRide: the link between the website and server.js. Creates window.SRF, used by every page.
   Must load after js/config.js and before login.js, signup.js, dash.js and the dashboard pages. */
(function (w) {
  var BASE = String(w.SAFERIDE_API || '').replace(/\/+$/, '');
  var HOME = { student: 'student.html', driver: 'driver.html', admin: 'admin.html' };
  var TK = 'sr_token';

  /* ---------- sign-in token ---------- */
  function token() {
    try { return sessionStorage.getItem(TK) || localStorage.getItem(TK) || ''; } catch (e) { return ''; }
  }
  function setToken(t, remember) {
    try {
      sessionStorage.removeItem(TK); localStorage.removeItem(TK);
      if (t) (remember ? localStorage : sessionStorage).setItem(TK, t);
    } catch (e) {}
  }
  function toLogin() {
    setToken('');
    try { sessionStorage.removeItem('sr_user'); } catch (e) {}
    if (!/(^|\/)(index\.html)?$/.test(location.pathname)) location.replace('index.html');
  }

  /* ---------- one request to the server ----------
     Resolves with the JSON reply. Rejects with the server's JSON plus .status,
     or with { offline: true } when the server cannot be reached. */
  function req(method, path, body) {
    var h = { Accept: 'application/json' }, t = token();
    if (t) h.Authorization = 'Bearer ' + t;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    var opt = { method: method, headers: h };
    if (body !== undefined) opt.body = JSON.stringify(body);
    try { if (w.AbortSignal && AbortSignal.timeout) opt.signal = AbortSignal.timeout(20000); } catch (e) {}
    return fetch(BASE + path, opt).then(function (r) {
      return r.text().then(function (txt) {
        var d = {};
        try { d = txt ? JSON.parse(txt) : {}; } catch (e) { d = {}; }
        if (!d || typeof d !== 'object') d = { value: d };
        if (!r.ok) { d.status = r.status; throw d; }
        return d;
      });
    }, function () { throw { offline: true }; });
  }

  /* repeat a GET every few seconds and hand the result to cb. Returns a function that stops it. */
  function poll(path, cb, every) {
    var stopped = false;
    function run() {
      if (stopped) return;
      req('GET', typeof path === 'function' ? path() : path)
        .then(function (d) { try { cb(d); } catch (e) { console.error(e); } },
              function (e) { if (e && e.status === 401) toLogin(); })
        .then(function () { if (!stopped) setTimeout(run, every || 5000); });
    }
    run();
    return function () { stopped = true; };
  }

  function isAdmin() { return !!(SRF.user && SRF.user.role === 'admin'); }
  var LIST = {
    alerts: function () { return '/api/alerts'; },
    busLog: function () { return '/api/buslog'; },
    complaints: function () { return isAdmin() ? '/api/complaints' : '/api/complaints/mine'; },
    myComplaints: function () { return '/api/complaints/mine'; }   /* the student's own complaints and the office replies */
  };

  var SRF = {
    /* true when the pages come from the SafeRide server (http://localhost:3000 or the cloud address) */
    live: location.protocol !== 'file:' || !!BASE,
    demo: false,
    user: null,
    req: req,

    /* ---------- accounts ---------- */
    signIn: function (username, password, remember) {
      return req('POST', '/api/login', { username: username, password: password }).then(function (d) {
        setToken(d.token, remember);
        return { role: d.role, name: d.name, href: HOME[d.role] || 'index.html' };
      }, function (e) {
        if (e && e.status === 403) throw { declined: true };
        if (e && (e.offline || e.status >= 500 || e.status === 404)) throw { offline: true };
        throw e || {};
      });
    },
    auth: { signOut: function () { toLogin(); return Promise.resolve(); } },
    me: function () { return req('GET', '/api/me'); },
    /* run a dashboard only for a signed-in person with the right role; anyone else goes back to sign in */
    guard: function (role, fn) {
      var roles = [].concat(role);
      if (!token()) return toLogin();
      req('GET', '/api/me').then(function (u) {
        if (roles.indexOf(u.role) < 0) { location.replace(HOME[u.role] || 'index.html'); return; }
        SRF.user = u;
        try { sessionStorage.setItem('sr_user', JSON.stringify({ role: u.role, user: u.name })); } catch (e) {}
        fn(u);
      }, function (e) {
        if (e && e.offline) { alert('The SafeRide server is not reachable. Make sure it is running (npm start) and refresh.'); return; }
        toLogin();
      });
    },
    changePassword: function (current, next) { return req('POST', '/api/me/password', { current: current, next: next }); },
    signup: function (d) { return req('POST', '/api/signup', d); },

    /* ---------- admin: requests and users ---------- */
    listRequests: function (cb) { return poll('/api/requests', cb, 8000); },
    issue: function (r) { return req('POST', '/api/requests/' + encodeURIComponent(r.id) + '/approve'); },
    decline: function (id) { return req('POST', '/api/requests/' + encodeURIComponent(id) + '/decline'); },
    listUsers: function (cb) { return poll('/api/users', cb, 8000); },
    updateUser: function (uid, d) { return req('PATCH', '/api/users/' + encodeURIComponent(uid), d); },

    /* ---------- live buses ---------- */
    watchBuses: function (cb) { return poll('/api/live', cb, 3000); },
    sendLocation: function (d) { return req('POST', '/api/location', d); },
    trip: function (action) { return req('POST', '/api/trip', { action: action }); },
    setStop: function (n, lat, lng) { return req('PUT', '/api/stops/' + n, { lat: lat, lng: lng }); },
    myAlerts: function (cb) { return poll('/api/my-alerts', cb, 8000); },

    /* ---------- alerts, complaints, bus records ---------- */
    list: function (coll, cb) {
      var p = LIST[coll];
      if (!p) { console.warn('SRF.list: unknown list "' + coll + '"'); return function () {}; }
      return poll(p, function (d) { cb(Array.isArray(d) ? d : []); }, 5000);
    },
    add: function (coll, o) {
      if (coll === 'alerts') return req('POST', '/api/alerts', o);
      if (coll === 'complaints') return req('POST', '/api/complaints', { text: o && o.text, bus: o && o.bus });
      return Promise.reject({ error: 'unknown list ' + coll });
    },
    remove: function (coll, item) {
      if (coll === 'complaints' && item && item.id != null) return req('DELETE', '/api/complaints/' + encodeURIComponent(item.id));
      return Promise.resolve({ ok: 1 });
    },
    clear: function (coll) {
      if (coll === 'alerts') return req('DELETE', '/api/alerts');
      if (coll === 'busLog') return req('DELETE', '/api/buslog');
      return Promise.resolve({ ok: 1 });
    },
    myComplaints: function () { return req('GET', '/api/complaints/mine'); },
    editComplaint: function (id, d) { return req('PATCH', '/api/complaints/' + encodeURIComponent(id), d); },
    reply: function (id, d) { return req('POST', '/api/complaints/' + encodeURIComponent(id) + '/reply', d); },

    /* ---------- alert sound and phone notifications ---------- */
    feed: function (q) { return req('GET', '/api/alerts/feed' + (q || '')); },
    alertNumber: function () { return req('GET', '/api/alert-number'); },
    pushKey: function () { return req('GET', '/api/push/key'); },
    pushSub: function (sub) { return req('POST', '/api/push/subscribe', sub); },

    /* ---------- demo-mode helpers (used only when no server is connected) ---------- */
    makeUser: function (name) {
      var f = String(name || '').toLowerCase().split(/\s+/)[0].replace(/[^a-z]/g, '').slice(0, 8) || 'user';
      return f + (1000 + Math.floor(Math.random() * 9000));
    },
    makePw: function () {
      var A = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789', o = '', i;
      for (i = 0; i < 10; i++) o += A.charAt(Math.floor(Math.random() * A.length));
      return o;
    }
  };

  w.SRF = SRF;
})(window);