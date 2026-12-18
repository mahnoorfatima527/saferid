/* Admin operations: manual SOS alarm + overlay, emergencies & automatic alerts centre (acknowledge / resolve),
   trips, student change requests and direct assignment correction, assignment history, driver accounts, stop coordinates,
   and the fleet status table. Loaded after admin.js. Everything comes from the server; nothing here is sample data. */
(function(w){
  var $=function(id){return document.getElementById(id)},esc=function(s){return SR.esc(s==null?'':s)};
  var EM=[],AL=[],TRA=[],ACR=[],BUSES=[],started=false,seenEm={},lastOpenAlerts=0;
  var INC={accident:'Road accident',security:'Hijacking / security threat',flat_tyre:'Flat tyre',breakdown:'Mechanical breakdown',medical:'Medical emergency',other:'Other emergency'};
  var TT={regular:'Regular college route',fuel:'Fuel / petrol',workshop:'Workshop / maintenance',other:'Other official movement'};
  var AT={spd:'Over-speed',gps_lost:'GPS signal lost',device_offline:'Tracker offline',stoppage:'Unexpected stop',invalid_gps:'Invalid GPS data',power_cut:'Tracker power cut',tamper:'Tracker tamper alarm',sos:'SOS button on the tracker',call:'Call-back request',reset:'Password reset request'};
  var ST={active:['crit','Active'],acknowledged:['ack','Acknowledged'],recovered:['rec','Recovered'],resolved:['mut','Resolved']};
  function pill(s){var x=ST[s]||['mut',s];return '<span class="pill '+x[0]+'">'+x[1]+'</span>'}
  function mapA(lat,lng,txt){return lat==null?'':'<a href="https://www.google.com/maps?q='+encodeURIComponent(lat)+','+encodeURIComponent(lng)+'" target="_blank" rel="noopener">'+(txt||'Open in Maps')+'</a>'}
  function clock(t){return t?SR.clock(t):'-'}
  function why(e){return e&&e.offline?'Cannot reach the server.':e&&e.status===401?'Your sign-in has expired. Log in again.':e&&e.status===409?'Already done by another admin. The list has been refreshed.':(e&&e.detail)||'Could not save. Please try again.'}
  /* re-render only when something changed (the list entry animation would otherwise replay on every poll) */
  function setHtml(el,html){if(el&&el._h!==html){el._h=html;el.innerHTML=html}}
  function ask(title,label,def){var v=w.prompt(title+(label?'\n'+label:''),def||'');return v===null?null:v.trim()}

  /* ================= alarm (manual SOS) ================= */
  var AC=null,timer=null,bursts=0,fallback=null;
  function ctx(){if(!AC){var C=w.AudioContext||w.webkitAudioContext;if(C)try{AC=new C()}catch(e){}}if(AC&&AC.state==='suspended')AC.resume().catch(function(){});return AC}
  function soundReady(){return !!(AC&&AC.state==='running')}
  function burst(){
    var c=ctx();bursts++;
    if(c&&c.state==='running'){
      var g=c.createGain();g.connect(c.destination);g.gain.value=.55;var t=c.currentTime+.02;
      for(var i=0;i<6;i++){var o=c.createOscillator();o.type='sawtooth';o.frequency.setValueAtTime(i%2?1250:820,t+i*.25);o.connect(g);o.start(t+i*.25);o.stop(t+i*.25+.23)}
      setTimeout(function(){try{g.disconnect()}catch(e){}},1800);
    }else{
      /* WebAudio blocked: try the siren file (may also be blocked until the admin clicks once) */
      if(!fallback){fallback=new Audio('assets/alert-siren.wav');fallback.loop=true}
      var p=fallback.play();if(p&&p.catch)p.catch(function(){})}
    try{if(navigator.vibrate&&(!navigator.userActivation||navigator.userActivation.hasBeenActive))navigator.vibrate([400,150,400])}catch(e){}
    $('sosSnd').hidden=soundReady()||(fallback&&!fallback.paused);$('armSound').hidden=soundReady();
  }
  function startAlarm(){if(timer)return;burst();timer=setInterval(burst,1600)}
  function stopAlarm(){clearInterval(timer);timer=null;if(fallback){fallback.pause();fallback.currentTime=0}try{navigator.vibrate&&navigator.vibrate(0)}catch(e){}}
  function arm(){ctx();setTimeout(function(){$('armSound').hidden=soundReady();if(soundReady()){var c=AC,o=c.createOscillator(),g=c.createGain();g.gain.value=.05;o.connect(g);g.connect(c.destination);o.start();o.stop(c.currentTime+.08)}},200)}
  $('armSound').addEventListener('click',function(){arm();SR.toast('Emergency alarm sound is on for this page.')});
  $('sosSndBtn').addEventListener('click',function(){arm();if(fallback)fallback.play().catch(function(){});setTimeout(burst,250)});
  ['click','keydown','touchstart'].forEach(function(ev){document.addEventListener(ev,function(){if(!soundReady())ctx();setTimeout(function(){$('armSound').hidden=soundReady()},150)},{passive:true})});

  /* ================= emergencies ================= */
  function emWho(e){return esc(e.reporter||'-')+(e.reporterRole==='driver'?' (driver)':e.reporterRole==='student'?' (passenger)':'')}
  function emLoc(e){var l=e.location;if(!l)return 'Not available';
    var src={phone:'reporter\'s phone GPS',hardware:'bus GPS tracker',last_known_phone:'LAST KNOWN driver phone position',last_known_hardware:'LAST KNOWN tracker position'}[l.source]||l.source;
    return mapA(l.lat,l.lng,(+l.lat).toFixed(5)+', '+(+l.lng).toFixed(5))+' <small>('+esc(src)+(l.at?', '+esc(clock(l.at)):'')+(l.accuracy!=null?', ±'+Math.round(l.accuracy)+' m':'')+')</small>'}
  function renderOverlay(){
    var active=EM.filter(function(e){return e.status==='active'}),ack=EM.filter(function(e){return e.status==='acknowledged'});
    var ov=$('sosOverlay');
    if(active.length){
      $('sosOvT').textContent=active.length>1?active.length+' SOS emergencies':'SOS on '+(active[0].bus||'a bus');
      setHtml($('sosOvList'),active.map(function(e){return '<div class="sos-item"><h3>'+esc(e.incident||'Emergency')+' · '+esc(e.bus||'Unknown bus')+(e.colour?' ('+esc(e.colour)+')':'')+'</h3><dl>'
        +'<dt>Reported by</dt><dd>'+emWho(e)+'</dd><dt>Driver</dt><dd>'+esc(e.driver||'-')+(e.driverPhone?' · <a href="tel:'+esc(e.driverPhone)+'">'+esc(e.driverPhone)+'</a>':'')+'</dd>'
        +'<dt>Time</dt><dd>'+esc(clock(e.createdAt))+' ('+esc(SR.ago(e.createdAt))+')</dd><dt>Location</dt><dd>'+emLoc(e)+'</dd>'
        +(e.note?'<dt>Note</dt><dd>'+esc(e.note)+'</dd>':'')+'<dt>Trip</dt><dd>'+(e.tripType?esc(TT[e.tripType]):'No active trip')+'</dd></dl>'
        +'<div class="acts"><button type="button" class="btn sos-ack" data-em-ack="'+e.id+'">Acknowledge (stop alarm)</button>'+(e.driverPhone?'<a class="btn ghost sos-call" href="tel:'+esc(e.driverPhone)+'">Call driver</a>':'')+'</div></div>'}).join(''));
      if(ov.hidden){ov.hidden=false;var b=ov.querySelector('[data-em-ack]');if(b)b.focus()}
      startAlarm();
    }else{ov.hidden=true;stopAlarm()}
    var bar=$('sosBar');
    if(ack.length){bar.hidden=false;setHtml(bar,ack.map(function(e){return '<span>OPEN EMERGENCY: '+esc(e.incident)+' on '+esc(e.bus||'?')+' · acknowledged '+esc(SR.ago(e.acknowledgedAt))+'</span><button type="button" data-em-res="'+e.id+'">Resolve</button>'}).join('')+'<button type="button" data-go-al>View</button>')}
    else bar.hidden=true;
  }
  function renderEmList(){
    var ul=$('eml');if(!ul)return;var all=$('emf').value==='all';
    var src=all?(EMALL||EM):EM;
    setHtml(ul,src.map(function(e){var done=e.status==='resolved';
      return '<li class="em'+(done?' done':'')+'"><span class="ic sos">!</span><div><b><span class="kind sos">SOS</span>'+esc(e.incident)+' · '+esc(e.bus||'-')+' '+pill(e.status)+'</b>'
        +'<span>'+emWho(e)+' · '+esc(clock(e.createdAt))+'</span><span class="meta">Location: '+emLoc(e)+'</span>'
        +(e.note?'<span class="meta">Note: '+esc(e.note)+'</span>':'')
        +(e.acknowledgedAt?'<span class="meta">Acknowledged '+esc(clock(e.acknowledgedAt))+' by '+esc(e.acknowledgedBy||'-')+'</span>':'')
        +(e.resolvedAt?'<span class="meta">Resolved '+esc(clock(e.resolvedAt))+' by '+esc(e.resolvedBy||'-')+(e.resolutionNote?': '+esc(e.resolutionNote):'')+'</span>':'')
        +'</div><div class="acts">'+(e.status==='active'?'<button type="button" class="btn danger sm" data-em-ack="'+e.id+'">Acknowledge</button>':'')
        +(!done?'<button type="button" class="btn sm" data-em-res="'+e.id+'">Resolve</button>':'')+'</div></li>'}).join('')
      ||'<li style="display:block;padding:0;border:0;background:none">'+SR.empty('bell',all?'No emergencies recorded':'No open emergencies','Manual SOS from drivers appears here and sounds the alarm.')+'</li>')}
  var EMALL=null;
  function loadEm(){return SRF.emergencies('open').then(function(a){
      a.forEach(function(e){if(!seenEm[e.id]){seenEm[e.id]=1;if(e.status==='active')try{if('Notification' in w&&Notification.permission==='granted'&&document.hidden)new Notification('SafeRide SOS',{body:(e.incident||'Emergency')+' on '+(e.bus||'a bus'),tag:'sos'+e.id,requireInteraction:true})}catch(x){}}});
      EM=a;renderOverlay();renderEmList();counts()},function(){})}
  function loadEmAll(){return SRF.emergencies('all').then(function(a){EMALL=a;renderEmList()},function(){})}
  $('emf').addEventListener('change',function(){if(this.value==='all')loadEmAll();else renderEmList()});
  function ackEm(id,btn){if(btn)btn.disabled=true;SRF.ackEmergency(id).then(function(){SR.toast('Emergency acknowledged. It stays open until resolved.');return loadEm()},function(e){SR.toast(why(e),true);loadEm()}).then(function(){if(btn)btn.disabled=false;if($('emf').value==='all')loadEmAll()})}
  function resEm(id){var n=ask('Resolve this emergency?','Resolution note (optional):');if(n===null)return;
    SRF.resolveEmergency(id,n).then(function(){SR.toast('Emergency resolved. It stays in the history.');loadEm();loadEmAll()},function(e){SR.toast(why(e),true);loadEm()})}

  /* ================= automatic alerts ================= */
  function renderAlerts(){
    var ul=$('feed2');if(!ul)return;
    setHtml(ul,AL.map(function(a){var auto=a.kind!=='request';
      var title=(a.type==='reset'?'':'<span class="kind auto">AUTO</span>')+esc(AT[a.type]||a.type);
      return '<li><span class="ic '+(a.type==='sos'||a.type==='power_cut'||a.type==='tamper'?'sos':a.type==='reset'?'rst':'spd')+'">'+(a.type==='reset'?'↻':'!')+'</span><div><b>'+title+' · '+esc(a.bus||a.who||'-')+' '+(auto?pill(a.status):'')+'</b>'
        +'<span>'+esc(a.detail||(a.type==='spd'&&a.speed!=null?Math.round(a.speed)+' km/h':a.type==='reset'?(a.who||'')+' · '+(a.phone||''):''))+'</span>'
        +'<span class="meta">'+esc(clock(a.at))+(a.occurrences>1?' · repeated '+a.occurrences+' times, last '+esc(clock(a.lastSeenAt)):'')+(a.lat!=null?' · '+mapA(a.lat,a.lng,'location'):'')+'</span>'
        +(a.recoveredAt?'<span class="meta">Recovered by itself '+esc(clock(a.recoveredAt))+'</span>':'')
        +(a.acknowledgedAt?'<span class="meta">Acknowledged by '+esc(a.acknowledgedBy||'-')+'</span>':'')
        +(a.resolvedAt?'<span class="meta">Resolved by '+esc(a.resolvedBy||'-')+(a.resolutionNote?': '+esc(a.resolutionNote):'')+'</span>':'')
        +'</div><div class="acts">'+(a.status==='active'?'<button type="button" class="btn ghost sm" data-al-ack="'+a.id+'">Acknowledge</button>':'')
        +(a.status!=='resolved'?'<button type="button" class="btn ghost sm" data-al-res="'+a.id+'">Resolve</button>':'')+'</div></li>'}).join('')
      ||'<li style="display:block;padding:0;border:0;background:none">'+SR.empty('bell','No alerts here','Automatic tracker and GPS alerts appear here.')+'</li>')}
  function loadAlerts(){return SRF.alertsList($('alf').value).then(function(a){AL=a;renderAlerts()},function(){})}
  function loadOpenCount(){return SRF.alertsList('open').then(function(a){lastOpenAlerts=a.filter(function(x){return x.type!=='reset'}).length;counts()},function(){})}
  $('alf').addEventListener('change',loadAlerts);

  /* ================= counts ================= */
  function counts(){
    var em=EM.length,n=em+lastOpenAlerts,b=$('nal');b.textContent=n;b.hidden=!n;
    var k=$('k3');if(k)SR.tween(k,n,0);var ks=$('k3s');if(ks)ks.textContent=em+' SOS · '+lastOpenAlerts+' automatic';
    var t=$('ntr');t.textContent=TRA.length;t.hidden=!TRA.length;
    var r=$('nas');if(r){r.textContent=PENDING;r.hidden=!PENDING}}
  var PENDING=0;

  /* ================= trips ================= */
  function pos(p){return p?mapA(p.lat,p.lng,(+p.lat).toFixed(4)+', '+(+p.lng).toFixed(4))+' <small>'+esc(SR.srcName(p.source))+'</small>':'<span class="mut">not recorded</span>'}
  function renderTrips(){
    var tb=$('tra');if(!tb)return;
    setHtml(tb,TRA.map(function(t){return '<tr><td><b>'+esc(t.busNumber)+'</b></td><td>'+esc(t.driver||'-')+'</td><td>'+esc(t.typeLabel)+(t.description?'<span class="mut">'+esc(t.description)+'</span>':'')+'</td><td>'+esc(clock(t.startedAt))+'<span class="mut">'+esc(SR.ago(t.startedAt))+'</span></td><td>'+pos(t.start)+'</td><td style="text-align:right"><button type="button" class="btn ghost sm" data-trip-end="'+t.id+'">End trip</button></td></tr>'}).join('')
      ||'<tr><td colspan="6">'+SR.empty('people','No active trips','A trip appears here when its driver presses START TRIP.')+'</td></tr>')}
  function loadTrips(){return SRF.currentTrip().then(function(a){TRA=Array.isArray(a)?a:[];renderTrips();counts()},function(){})}
  function loadTripHistory(){var q='?limit=200'+($('trfb').value?'&busId='+encodeURIComponent($('trfb').value):'')+($('trft').value?'&type='+$('trft').value:'');
    SRF.trips(q).then(function(a){$('trh').innerHTML=a.map(function(t){return '<tr><td><b>'+esc(t.busNumber)+'</b></td><td>'+esc(t.driver||'-')+'</td><td>'+esc(t.typeLabel)+(t.description?'<span class="mut">'+esc(t.description)+'</span>':'')+'</td><td>'+esc(clock(t.startedAt))+'</td><td>'+(t.endedAt?esc(clock(t.endedAt))+(t.endNote?'<span class="mut">'+esc(t.endNote)+(t.endedBy?' ('+esc(t.endedBy)+')':'')+'</span>':''):'<span class="pill ok">Active</span>')+'</td><td>'+(t.durationMin==null?'-':t.durationMin+' min')+'</td><td>'+pos(t.start)+'<br>'+pos(t.end)+'</td></tr>'}).join('')
      ||'<tr><td colspan="7">'+SR.empty('people','No trips yet','Trips appear here after drivers start them.')+'</td></tr>'},function(){})}
  ['trfb','trft'].forEach(function(id){$(id).addEventListener('change',loadTripHistory)});

  /* ================= change requests + assignment ================= */
  function acrPill(s){var x={pending:['warn','Pending'],approved:['ok','Approved'],rejected:['crit','Rejected'],cancelled:['mut','Cancelled']}[s]||['mut',s];return '<span class="pill '+x[0]+'">'+x[1]+'</span>'}
  function renderAcr(){
    var ul=$('acrl');if(!ul)return;
    setHtml(ul,ACR.map(function(q){var c=q.current,r=q.requested;
      return '<li style="display:block"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><div><b>'+esc(q.student)+'</b> <span class="mut" style="display:inline">'+esc(q.roll||'')+'</span> '+acrPill(q.status)
        +'<span class="meta">Now: '+esc(c.bus||'not assigned')+(c.stop?' · stop '+c.stopOrder+', '+esc(c.stop):'')+'</span>'
        +'<span class="meta">Asks for: <b style="display:inline">'+esc(r.bus)+' · stop '+r.stopOrder+', '+esc(r.stop)+'</b></span>'
        +(q.reason?'<span class="meta">Reason: '+esc(q.reason)+'</span>':'')+'<span class="meta">Sent '+esc(clock(q.createdAt))+(q.decidedAt?' · decided '+esc(clock(q.decidedAt))+(q.decidedBy?' by '+esc(q.decidedBy):''):'')+(q.adminNote?' · '+esc(q.adminNote):'')+'</span></div>'
        +(q.status==='pending'?'<div class="acts"><button type="button" class="btn sm" data-acr-ok="'+q.id+'">Approve</button><button type="button" class="btn danger sm" data-acr-no="'+q.id+'">Reject</button></div>':'')+'</div></li>'}).join('')
      ||'<li style="display:block;padding:0;border:0;background:none">'+SR.empty('people','No requests','Students\' bus / stop change requests appear here.')+'</li>')}
  function loadAcr(){return SRF.changeRequests($('acrf').value).then(function(a){ACR=a;renderAcr()},function(){})}
  function loadPending(){return SRF.changeRequests('pending').then(function(a){PENDING=a.length;counts();if($('acrf').value==='pending'){ACR=a;renderAcr()}},function(){})}
  $('acrf').addEventListener('change',loadAcr);
  function loadHistory(){SRF.assignmentHistory().then(function(a){$('ahb').innerHTML=a.map(function(h){return '<tr><td>'+esc(clock(h.at))+'</td><td>'+esc(h.student||'-')+'</td><td>'+esc(h.from||'-')+'</td><td>'+esc(h.to||'-')+'</td><td>'+esc({signup:'Sign-up',request:'Approved request',admin:'Office correction',system:'System'}[h.source]||h.source)+(h.note?'<span class="mut">'+esc(h.note)+'</span>':'')+'</td><td>'+esc(h.by||'-')+'</td></tr>'}).join('')
    ||'<tr><td colspan="6">'+SR.empty('people','No changes yet','Assignment changes appear here.')+'</td></tr>'},function(){})}
  function busesLoaded(){return BUSES.length?Promise.resolve(BUSES):SRF.buses().then(function(a){BUSES=a;fillBusSelects();return a})}
  function fillBusSelects(){var o=BUSES.map(function(b){return '<option value="'+b.id+'">'+esc(b.busNumber)+(b.colour?' ('+esc(b.colour)+')':'')+'</option>'}).join('');
    var fb=$('trfb');if(fb&&fb.options.length<2)fb.insertAdjacentHTML('beforeend',o);
    var dv=$('dvBus');if(dv)dv.innerHTML='<option value="">No bus yet</option>'+o}
  function dialog(id,html){var d=$(id);if(!d){d=document.createElement('dialog');d.id=id;d.className='wide';document.body.appendChild(d);d.addEventListener('click',function(e){if(e.target===d)d.close()})}d.innerHTML='<div class="db">'+html+'</div>';d.showModal();return d}
  function assignDialog(u){busesLoaded().then(function(){
    var d=dialog('asgDlg','<h3>Bus and stop for '+esc(u.name)+'</h3><p>Now: '+esc(u.busNumber||'not assigned')+(u.stopName?' · '+esc(u.stopName):'')+'</p>'
      +'<label class="fld"><span>Bus</span><select id="asgBus"><option value="">Not assigned</option>'+BUSES.map(function(b){return '<option value="'+b.id+'"'+(String(b.id)===String(u.busDbId)?' selected':'')+'>'+esc(b.busNumber)+'</option>'}).join('')+'</select></label>'
      +'<label class="fld"><span>Stop</span><select id="asgStop"></select></label><label class="fld"><span>Note (kept in the history)</span><input id="asgNote" type="text" maxlength="300" placeholder="e.g. corrected after phone call"></label>'
      +'<div class="acts"><button type="button" class="btn ghost" id="asgX">Cancel</button><button type="button" class="btn" id="asgOk">Save</button></div>');
    function stops(){var b=BUSES.filter(function(x){return String(x.id)===d.querySelector('#asgBus').value})[0];
      d.querySelector('#asgStop').innerHTML=b?b.stops.map(function(s){return '<option value="'+s.id+'"'+(String(s.id)===String(u.stopId)?' selected':'')+'>'+s.order+'. '+esc(s.name)+'</option>'}).join(''):'<option value="">-</option>'}
    d.querySelector('#asgBus').onchange=stops;stops();
    d.querySelector('#asgX').onclick=function(){d.close()};
    d.querySelector('#asgOk').onclick=function(){var bus=d.querySelector('#asgBus').value,stop=d.querySelector('#asgStop').value;
      SRF.setAssignment(u.uid,{busId:bus===''?null:+bus,stopId:stop===''?null:+stop,note:d.querySelector('#asgNote').value}).then(function(r){d.close();SR.toast('Saved: '+r.to+'. The student has been notified.');loadHistory()},function(e){SR.toast(e&&e.error==='stop_not_on_bus'?'That stop is not on this bus\'s route.':why(e),true)})}})}
  function historyDialog(u){SRF.assignmentHistory(u.uid).then(function(a){dialog('ahDlg','<h3>Assignment history · '+esc(u.name)+'</h3><div class="hist-wrap"><table class="hist-tbl"><thead><tr><th>Time</th><th>From</th><th>To</th><th>How</th><th>By</th></tr></thead><tbody>'
    +(a.map(function(h){return '<tr><td>'+esc(clock(h.at))+'</td><td>'+esc(h.from)+'</td><td>'+esc(h.to)+'</td><td>'+esc(h.source)+(h.note?' · '+esc(h.note):'')+'</td><td>'+esc(h.by||'-')+'</td></tr>'}).join('')||'<tr><td colspan="5">No changes recorded.</td></tr>')
    +'</tbody></table></div><div class="acts" style="margin-top:14px"><button type="button" class="btn ghost" onclick="this.closest(\'dialog\').close()">Close</button></div>')},function(e){SR.toast(why(e),true)})}

  /* ================= drivers + stops ================= */
  $('dvf').addEventListener('submit',function(e){e.preventDefault();var b=this.querySelector('button[type=submit]');b.disabled=true;
    SRF.createDriver({name:$('dvName').value.trim(),phone:$('dvPhone').value.trim(),username:$('dvUser').value.trim().toLowerCase(),busId:$('dvBus').value===''?null:+$('dvBus').value})
      .then(function(r){$('dvf').reset();credDialog('Driver account created',r.username,r.password);BUSES=[];busesLoaded()},function(er){SR.toast(er&&er.error==='username_taken'?'That username is already used.':why(er),true)}).then(function(){b.disabled=false})});
  function credDialog(title,un,pwd){var d=dialog('drvCred','<h3>'+esc(title)+'</h3><p>Give these to the driver privately. The password is shown only now and is stored only as a hash.</p><div class="kv"><span>Username</span><b>'+esc(un)+'</b></div><div class="kv"><span>Password</span><b>'+esc(pwd)+'</b></div><div class="acts"><button type="button" class="btn" onclick="this.closest(\'dialog\').close()">Done</button></div>');return d}
  function stopsDialog(busDbId){SRF.buses().then(function(list){var b=list.filter(function(x){return String(x.id)===String(busDbId)})[0];if(!b)return;
    var d=dialog('stopsDlg','<h3>Stops of '+esc(b.busNumber)+'</h3><p>Names and order are fixed by the transport office. Enter coordinates only from a real survey (for example, standing at the stop with a phone). Empty = not known yet; nothing is guessed.</p><div class="hist-wrap"><table class="hist-tbl stops-tbl"><thead><tr><th>#</th><th>Stop</th><th>Latitude</th><th>Longitude</th><th></th></tr></thead><tbody>'
      +b.stops.map(function(s){return '<tr><td>'+s.order+'</td><td>'+esc(s.name)+'</td><td><input type="text" inputmode="decimal" data-lat="'+s.id+'" value="'+(s.lat==null?'':s.lat)+'"></td><td><input type="text" inputmode="decimal" data-lng="'+s.id+'" value="'+(s.lng==null?'':s.lng)+'"></td><td><button type="button" class="btn ghost sm" data-stop-save="'+s.id+'">Save</button></td></tr>'}).join('')
      +'</tbody></table></div><div class="acts" style="margin-top:14px"><button type="button" class="btn ghost" onclick="this.closest(\'dialog\').close()">Close</button></div>');
    d.addEventListener('click',function(e){var x=e.target.closest('[data-stop-save]');if(!x)return;var id=x.dataset.stopSave,la=d.querySelector('[data-lat="'+id+'"]').value.trim(),ln=d.querySelector('[data-lng="'+id+'"]').value.trim();
      SRF.setStop(id,la===''&&ln===''?{lat:null,lng:null}:{lat:la,lng:ln}).then(function(){SR.toast('Stop saved.');SRF.buses().then(function(l){SR.registerBuses(l)})},function(er){SR.toast(why(er),true)})})})}

  /* ================= fleet status table (overview) ================= */
  function freshCell(b){var f=b.freshness||'unavailable';return '<span class="fresh '+f+'">'+{live:'Live',stale:'Stale',unavailable:'Unavailable'}[f]+'</span>'+(b.recordedAt?'<span class="mut">'+esc(SR.when(b.recordedAt))+'</span>':'')}
  function renderFleet(){
    var F=w.SRGPS?SRGPS.fleet().list:[],tb=$('fleet');if(!tb)return;
    setHtml(tb,F.map(function(b){var h=b.hardware||{},p=b.phone||{},over=b.freshness==='live'&&b.speed!=null&&b.speed>SR.LIMIT;
      return '<tr><td><b>'+esc(b.busNumber)+'</b><span class="mut">'+esc(b.colour||'')+' · '+esc(b.trackingMethod==='phone'?'driver phone GPS only':'J16 tracker + phone backup')+'</span></td>'
        +'<td>'+esc(b.driver||'-')+'</td><td>'+(b.trip&&b.trip.active?'<span class="pill ok">On trip</span><span class="mut">'+esc(TT[b.trip.type]||'')+' · since '+esc(clock(b.trip.startedAt))+'</span>':'<span class="pill mut">No trip</span>')+'</td>'
        +'<td>'+(b.source?'<span class="gsrc'+(b.source==='phone'?' phone':'')+(b.freshness!=='live'?' last':'')+'">'+esc(SR.srcName(b.source))+'</span>':'<span class="gsrc none">None</span>')
          +'<span class="mut">Tracker: '+esc({online:'online',no_fix:'connected, no fix',offline:'offline',not_installed:'none fitted',disabled:'disabled'}[h.status]||h.status)+' · phone: '+(p.status==='active'?'sharing':'off')+'</span></td>'
        +'<td>'+(over?'<span class="pill crit">Over-speed</span> ':'')+freshCell(b)+(b.lat!=null?'<span class="mut">'+mapA(b.lat,b.lng,(+b.lat).toFixed(5)+', '+(+b.lng).toFixed(5))+(b.freshness==='live'?' · '+Math.round(b.speed||0)+' km/h':'')+'</span>':'')+'</td></tr>'}).join('')
      ||'<tr><td colspan="5">'+SR.empty('people','Loading the fleet…','')+'</td></tr>')}

  /* ================= events ================= */
  document.addEventListener('click',function(e){var t=e.target,b;
    if((b=t.closest('[data-em-ack]')))return ackEm(b.dataset.emAck,b);
    if((b=t.closest('[data-em-res]')))return resEm(b.dataset.emRes);
    if(t.closest('[data-go-al]')){if(document.body.classList.contains('has-side'))location.hash='alerts';else{var tab=document.querySelector('.tab[data-t="al"]');if(tab)tab.click()}return}
    if((b=t.closest('[data-al-ack]')))return SRF.ackAlert(b.dataset.alAck).then(function(){SR.toast('Alert acknowledged.');loadAlerts();loadOpenCount()},function(er){SR.toast(why(er),true);loadAlerts()});
    if((b=t.closest('[data-al-res]'))){var n=ask('Resolve this alert?','Note (optional):');if(n===null)return;return SRF.resolveAlert(b.dataset.alRes,n).then(function(){SR.toast('Alert resolved. It stays in the history.');loadAlerts();loadOpenCount()},function(er){SR.toast(why(er),true);loadAlerts()})}
    if((b=t.closest('[data-trip-end]'))){var nt=ask('End this trip for the driver?','Note (kept with the trip):','Ended by the transport office');if(nt===null)return;return SRF.adminEndTrip(b.dataset.tripEnd,nt).then(function(){SR.toast('Trip ended. Parents no longer see the bus.');loadTrips();loadTripHistory()},function(er){SR.toast(why(er),true)})}
    if((b=t.closest('[data-acr-ok]'))){var n1=ask('Approve this change?','Note to the student (optional):');if(n1===null)return;return SRF.approveChange(b.dataset.acrOk,n1).then(function(){SR.toast('Approved. The assignment is updated and the student notified.');loadAcr();loadPending();loadHistory()},function(er){SR.toast(why(er),true);loadAcr()})}
    if((b=t.closest('[data-acr-no]'))){var n2=ask('Reject this change?','Reason for the student (optional):');if(n2===null)return;return SRF.rejectChange(b.dataset.acrNo,n2).then(function(){SR.toast('Rejected. The current assignment is kept and the student notified.');loadAcr();loadPending()},function(er){SR.toast(why(er),true);loadAcr()})}
    if((b=t.closest('[data-as]'))){var u=(w.SRADMIN&&SRADMIN.user)?SRADMIN.user(b.dataset.as):null;if(u)assignDialog(u);return}
    if((b=t.closest('[data-ah]'))){var u2=(w.SRADMIN&&SRADMIN.user)?SRADMIN.user(b.dataset.ah):null;if(u2)historyDialog(u2);return}
    if((b=t.closest('[data-drv-reset]'))){if(!confirm('Issue a new password for this driver? The old one stops working at once.'))return;return SRF.resetDriverPassword(b.dataset.drvReset).then(function(r){credDialog('New password for '+r.username,r.username,r.password)},function(er){SR.toast(why(er),true)})}
    if((b=t.closest('[data-stops]')))return stopsDialog(b.dataset.stops);
  });

  function onTab(t){if(t==='tr'){loadTrips();loadTripHistory()}if(t==='al'){loadAlerts();loadEm();if($('emf').value==='all')loadEmAll()}if(t==='st'){loadAcr();loadHistory()}if(t==='bu')busesLoaded()}
  var HASH={trips:'tr',alerts:'al',students:'st',buses:'bu'};
  w.addEventListener('hashchange',function(){var k=HASH[location.hash.slice(1)];if(k)onTab(k)});
  function start(){if(started)return;started=true;var hk=HASH[location.hash.slice(1)];if(hk)setTimeout(function(){onTab(hk)},300);
    $('armSound').hidden=false;
    busesLoaded();loadEm();loadOpenCount();loadTrips();loadPending();loadAlerts();
    setInterval(loadEm,3000);setInterval(loadOpenCount,8000);setInterval(loadTrips,6000);setInterval(loadPending,10000);
    setInterval(function(){var al=$('p-al');if(al&&!al.hidden)loadAlerts()},6000);
    setInterval(renderFleet,1000);
  }
  w.SROPS={emergencies:function(){return EM.slice()},start:start,onTab:onTab,renderFleet:renderFleet,openCount:function(){return EM.length+lastOpenAlerts},
    alarmState:function(){return {ringing:!!timer,bursts:bursts,sound:soundReady()?'webaudio':(fallback&&!fallback.paused?'audio-file':'blocked'),overlay:!$('sosOverlay').hidden}}};
})(window);
