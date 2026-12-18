/* Student bus + stop assignment.
 *  - chosen at sign-up (validated: the stop must belong to the chosen bus's route), saved when the office approves the account;
 *  - after that the student cannot change it: only a change request, which the admin approves or rejects;
 *  - the admin can also correct an assignment directly;
 *  - every change is written to student_assignment_history. */
'use strict';
const express = require('express');

module.exports = function assignmentRoutes({ db, notifier, auth, admin, h, str, limited, clientIp, onChange }) {
  const r = express.Router();
  const student = auth(['student']);
  const int = v => { const x = Number(v); return Number.isInteger(x) && x > 0 ? x : null; };

  /* the stop, only if it is on the given bus's route */
  async function stopOnBus(q, busId, stopId) {
    const [[s]] = await q.query(`SELECT s.id stop_id,s.stop_order,s.stop_name,b.id bus_id,b.bus_number,b.route_id FROM buses b
      JOIN route_stops s ON s.route_id=b.route_id WHERE b.id=? AND s.id=?`, [busId, stopId]);
    return s || null;
  }
  const label = a => a && a.bus_number ? a.bus_number + (a.stop_name ? ' · stop ' + a.stop_order + ', ' + a.stop_name : ' · no stop') : 'Not assigned';
  async function current(q, userId, lock) {
    const [[a]] = await q.query(`SELECT s.user_id,s.bus_id,s.stop_id,b.bus_number,rs.stop_order,rs.stop_name FROM students s
      LEFT JOIN buses b ON b.id=s.bus_id LEFT JOIN route_stops rs ON rs.id=s.stop_id WHERE s.user_id=?${lock ? ' FOR UPDATE' : ''}`, [userId]);
    return a || null;
  }

  /* change a student's assignment inside the caller's transaction and record it */
  async function apply(con, userId, busId, stopId, meta) {
    const before = await current(con, userId, true);
    if (!before) throw Object.assign(new Error('not a student'), { status: 404, code: 'not_student' });
    let next = null;
    if (busId != null) {
      next = await stopOnBus(con, busId, stopId);
      if (!next) throw Object.assign(new Error('stop not on bus'), { status: 400, code: 'stop_not_on_bus' });
      await con.query('UPDATE students SET bus_id=?, route_id=?, stop_id=?, stop_no=? WHERE user_id=?', [next.bus_id, next.route_id, next.stop_id, next.stop_order, userId]);
    } else await con.query('UPDATE students SET bus_id=NULL, route_id=NULL, stop_id=NULL, stop_no=NULL WHERE user_id=?', [userId]);
    await con.query(`INSERT INTO student_assignment_history (student_user_id,old_bus_id,old_stop_id,new_bus_id,new_stop_id,old_label,new_label,changed_by,change_source,request_id,note,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [userId, before.bus_id, before.stop_id, next ? next.bus_id : null, next ? next.stop_id : null,
      label(before), next ? label(next) : 'Not assigned', meta.by || null, meta.source, meta.requestId || null, meta.note || null, Date.now()]);
    return { before, after: next };
  }
  async function tx(fn) {
    const con = await db.getConnection();
    try { await con.beginTransaction(); const v = await fn(con); await con.commit(); return v; }
    catch (e) { await con.rollback().catch(() => {}); throw e; }
    finally { con.release(); }
  }
  const fail = (res, e) => { if (e.status) return res.status(e.status).json({ error: e.code }); throw e; };

  /* ---- public: buses and their stops for the sign-up form (no coordinates, no phone numbers) ---- */
  r.get('/public/routes', h(async (req, res) => {
    if (limited('pr:' + clientIp(req), 120, 600000)) return res.status(429).json({ error: 'rate' });
    const [buses] = await db.query("SELECT b.id,b.bus_number busNumber,b.colour,r.code routeCode,b.route_id FROM buses b JOIN routes r ON r.id=b.route_id WHERE b.availability<>'unavailable' OR b.availability IS NULL ORDER BY b.bus_number");
    const [stops] = await db.query('SELECT id,route_id,stop_order,stop_name FROM route_stops ORDER BY route_id,stop_order');
    res.json(buses.map(b => ({ id: b.id, busNumber: b.busNumber, colour: b.colour, routeCode: b.routeCode,
      stops: stops.filter(s => s.route_id === b.route_id).map(s => ({ id: s.id, order: s.stop_order, name: s.stop_name })) })));
  }));

  /* ---- student ---- */
  r.get('/me/assignment', student, h(async (req, res) => {
    const a = await current(db, req.user.id);
    const [[p]] = await db.query(`SELECT q.id,q.reason,q.created_at createdAt,b.bus_number busNumber,s.stop_order stopOrder,s.stop_name stopName FROM assignment_change_requests q
      JOIN buses b ON b.id=q.requested_bus_id JOIN route_stops s ON s.id=q.requested_stop_id WHERE q.student_user_id=? AND q.status='pending'`, [req.user.id]);
    const [last] = await db.query(`SELECT q.id,q.status,q.admin_note adminNote,q.decided_at decidedAt,b.bus_number busNumber,s.stop_name stopName FROM assignment_change_requests q
      JOIN buses b ON b.id=q.requested_bus_id JOIN route_stops s ON s.id=q.requested_stop_id WHERE q.student_user_id=? AND q.status IN ('approved','rejected') ORDER BY q.decided_at DESC LIMIT 1`, [req.user.id]);
    res.json({ busId: a ? a.bus_id : null, busNumber: a ? a.bus_number : null, stopId: a ? a.stop_id : null, stopOrder: a ? a.stop_order : null,
      stopName: a ? a.stop_name : null, locked: true,
      pending: p ? Object.assign(p, { createdAt: +p.createdAt }) : null,
      lastDecision: last[0] ? Object.assign(last[0], { decidedAt: +last[0].decidedAt }) : null });
  }));
  r.post('/assignment-requests', student, h(async (req, res) => {
    if (limited('acr:' + req.user.id, 5, 3600000)) return res.status(429).json({ error: 'rate' });
    const b = req.body || {}, busId = int(b.busId), stopId = int(b.stopId);
    if (!busId || !stopId) return res.status(400).json({ error: 'invalid' });
    const target = await stopOnBus(db, busId, stopId);
    if (!target) return res.status(400).json({ error: 'stop_not_on_bus' });
    const cur = await current(db, req.user.id);
    if (!cur) return res.status(404).json({ error: 'not_student' });
    if (cur.bus_id === busId && cur.stop_id === stopId) return res.status(400).json({ error: 'same_assignment' });
    let id;
    try {
      const [ins] = await db.query(`INSERT INTO assignment_change_requests (student_user_id,current_bus_id,current_stop_id,requested_bus_id,requested_stop_id,reason,status,created_at)
        VALUES (?,?,?,?,?,?,'pending',?)`, [req.user.id, cur.bus_id, cur.stop_id, busId, stopId, str(b.reason, 300) || null, Date.now()]);
      id = ins.insertId;
    } catch (e) { if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'pending_exists' }); throw e; }
    const notified = await notifier.notifyUsers(await notifier.adminIds(), { kind: 'assignment_request', title: 'Bus / stop change request',
      body: req.user.name + ' asks to move from ' + label(cur) + ' to ' + label(target) + '.', refType: 'assignment_request', refId: id, url: '/admin.html' }).catch(() => null);
    res.status(201).json({ ok: 1, id, notified });
  }));
  r.get('/assignment-requests/mine', student, h(async (req, res) => {
    const [rows] = await db.query(LIST_SQL + ' WHERE q.student_user_id=? ORDER BY q.id DESC LIMIT 20', [req.user.id]);
    res.json(rows.map(shape));
  }));
  r.post('/assignment-requests/:id/cancel', student, h(async (req, res) => {
    const [u] = await db.query("UPDATE assignment_change_requests SET status='cancelled', decided_at=? WHERE id=? AND student_user_id=? AND status='pending'",
      [Date.now(), int(req.params.id), req.user.id]);
    if (!u.affectedRows) return res.status(409).json({ error: 'not_pending' });
    res.json({ ok: 1 });
  }));
  r.get('/me/assignment-history', student, h(async (req, res) => {
    const [rows] = await db.query(HIST_SQL + ' WHERE h.student_user_id=? ORDER BY h.id DESC LIMIT 50', [req.user.id]);
    res.json(rows.map(hist));
  }));

  /* ---- admin ---- */
  const LIST_SQL = `SELECT q.*,u.name student,st.roll_no roll,cb.bus_number cur_bus,cs.stop_order cur_order,cs.stop_name cur_stop,
    rb.bus_number req_bus,rs.stop_order req_order,rs.stop_name req_stop,d.name decided_by_name
    FROM assignment_change_requests q JOIN users u ON u.id=q.student_user_id LEFT JOIN students st ON st.user_id=q.student_user_id
    LEFT JOIN buses cb ON cb.id=q.current_bus_id LEFT JOIN route_stops cs ON cs.id=q.current_stop_id
    LEFT JOIN buses rb ON rb.id=q.requested_bus_id LEFT JOIN route_stops rs ON rs.id=q.requested_stop_id LEFT JOIN users d ON d.id=q.decided_by`;
  const shape = q => ({ id: q.id, studentId: q.student_user_id, student: q.student, roll: q.roll, status: q.status, reason: q.reason, adminNote: q.admin_note,
    current: { busId: q.current_bus_id, bus: q.cur_bus, stopId: q.current_stop_id, stopOrder: q.cur_order, stop: q.cur_stop },
    requested: { busId: q.requested_bus_id, bus: q.req_bus, stopId: q.requested_stop_id, stopOrder: q.req_order, stop: q.req_stop },
    createdAt: +q.created_at, decidedAt: q.decided_at == null ? null : +q.decided_at, decidedBy: q.decided_by_name || null });
  const HIST_SQL = 'SELECT h.*,u.name by_name,s.name student FROM student_assignment_history h LEFT JOIN users u ON u.id=h.changed_by LEFT JOIN users s ON s.id=h.student_user_id';
  const hist = x => ({ id: x.id, studentId: x.student_user_id, student: x.student, from: x.old_label, to: x.new_label, source: x.change_source,
    by: x.by_name || null, requestId: x.request_id, note: x.note, at: +x.created_at });

  r.get('/assignment-requests', admin, h(async (req, res) => {
    const st = String(req.query.status || 'pending');
    const ok = ['pending', 'approved', 'rejected', 'cancelled'].includes(st);
    const [rows] = await db.query(LIST_SQL + (ok ? ' WHERE q.status=?' : '') + ' ORDER BY q.id DESC LIMIT 200', ok ? [st] : []);
    res.json(rows.map(shape));
  }));
  r.post('/assignment-requests/:id/approve', admin, h(async (req, res) => {
    const id = int(req.params.id), note = str((req.body || {}).note, 300) || null;
    let q;
    try {
      q = await tx(async con => {
        const [[row]] = await con.query('SELECT * FROM assignment_change_requests WHERE id=? FOR UPDATE', [id]);
        if (!row) throw Object.assign(new Error(), { status: 404, code: 'not_found' });
        if (row.status !== 'pending') throw Object.assign(new Error(), { status: 409, code: 'not_pending' });
        await apply(con, row.student_user_id, row.requested_bus_id, row.requested_stop_id, { by: req.user.id, source: 'request', requestId: id, note });
        await con.query("UPDATE assignment_change_requests SET status='approved', decided_at=?, decided_by=?, admin_note=? WHERE id=?", [Date.now(), req.user.id, note, id]);
        return row;
      });
    } catch (e) { return fail(res, e); }
    onChange();
    const [[d]] = await db.query(LIST_SQL + ' WHERE q.id=?', [id]);
    const out = shape(d);
    const notified = await notifier.notifyUsers([q.student_user_id], { kind: 'assignment_approved', title: 'Change request approved',
      body: 'Your bus and stop are now ' + out.requested.bus + ', stop ' + out.requested.stopOrder + ' (' + out.requested.stop + ').' + (note ? ' Note: ' + note : ''),
      refType: 'assignment_request', refId: id, url: '/student.html' }).catch(() => null);
    res.json({ ok: 1, request: out, notified });
  }));
  r.post('/assignment-requests/:id/reject', admin, h(async (req, res) => {
    const id = int(req.params.id), note = str((req.body || {}).note, 300) || null;
    const [[row]] = await db.query('SELECT * FROM assignment_change_requests WHERE id=?', [id]);
    if (!row) return res.status(404).json({ error: 'not_found' });
    const [u] = await db.query("UPDATE assignment_change_requests SET status='rejected', decided_at=?, decided_by=?, admin_note=? WHERE id=? AND status='pending'",
      [Date.now(), req.user.id, note, id]);
    if (!u.affectedRows) return res.status(409).json({ error: 'not_pending' });
    const notified = await notifier.notifyUsers([row.student_user_id], { kind: 'assignment_rejected', title: 'Change request not approved',
      body: 'Your bus and stop stay as they are.' + (note ? ' Note: ' + note : ''), refType: 'assignment_request', refId: id, url: '/student.html' }).catch(() => null);
    res.json({ ok: 1, notified });
  }));
  /* direct correction by the office */
  r.put('/students/:userId/assignment', admin, h(async (req, res) => {
    const userId = int(req.params.userId), b = req.body || {};
    const busId = b.busId === null || b.busId === '' ? null : int(b.busId), stopId = busId == null ? null : int(b.stopId);
    if (busId != null && !stopId) return res.status(400).json({ error: 'stop_required' });
    let out;
    try { out = await tx(con => apply(con, userId, busId, stopId, { by: req.user.id, source: 'admin', note: str(b.note, 300) || null })); }
    catch (e) { return fail(res, e); }
    /* a pending request that asked for exactly this is now fulfilled */
    if (busId) await db.query("UPDATE assignment_change_requests SET status='approved', decided_at=?, decided_by=?, admin_note='Applied by a direct correction' WHERE student_user_id=? AND status='pending' AND requested_bus_id=? AND requested_stop_id=?",
      [Date.now(), req.user.id, userId, busId, stopId]);
    onChange();
    const notified = await notifier.notifyUsers([userId], { kind: 'assignment_changed', title: 'Your bus / stop was updated',
      body: 'The transport office set your assignment to ' + (out.after ? label(out.after) : 'not assigned') + '.', refType: 'assignment', url: '/student.html' }).catch(() => null);
    res.json({ ok: 1, from: label(out.before), to: out.after ? label(out.after) : 'Not assigned', notified });
  }));
  r.get('/students/:userId/assignment-history', admin, h(async (req, res) => {
    const [rows] = await db.query(HIST_SQL + ' WHERE h.student_user_id=? ORDER BY h.id DESC LIMIT 100', [int(req.params.userId)]);
    res.json(rows.map(hist));
  }));
  r.get('/assignment-history', admin, h(async (req, res) => {
    const [rows] = await db.query(HIST_SQL + ' ORDER BY h.id DESC LIMIT ?', [Math.max(1, Math.min(500, parseInt(req.query.limit, 10) || 100))]);
    res.json(rows.map(hist));
  }));

  r.helpers = { stopOnBus, apply, label, current };
  return r;
};
