/* admin dashboard: GPS device management, dual-source fleet status, alert thresholds.
   Loaded after js/pages/admin.js; uses SRF (api.js) and SR (dash.js). */
(function(w){
  var esc=function(s){return SR.esc(s==null?'':s)},$=function(id){return document.getElementById(id)};
  var FLEET={byId:{},list:[]},DEV=[],UNK=[],started=false;
  var HW={online:['ok','Online'],no_fix:['amber','No fix'],offline:['crit','Offline'],not_installed:['mut','No tracker'],disabled:['nosig','Disabled'],never_connected:['mut','Never connected']};
  function pill(k){var x=HW[k]||['mut',k];return '<span class="pill '+x[0]+'">'+x[1]+'</span>'}
  function busy(id){var a=document.activeElement;return a&&a.closest&&a.closest('#'+id)&&/SELECT|INPUT|BUTTON/.test(a.tagName)}
  function mapLink(lat,lng,txt){return lat==null?'-':'<a href="https://www.google.com/maps?q='+encodeURIComponent(lat)+','+encodeURIComponent(lng)+'" target="_blank" rel="noopener">'+(txt||(+lat).toFixed(5)+', '+(+lng).toFixed(5))+'</a>'}
  var ERR={imei_exists:'This IMEI is already registered.',bus_has_device:'That bus already has a tracker.',bus_not_found:'Bus not found.',invalid:'Please check the details.',bus_exists:'A bus with that number already exists.',route_in_use:'That route code already belongs to another bus.'};
  function why(e){return e&&e.offline?'Cannot reach the server.':e&&e.status===401?'Your sign-in has expired. Log in again.':(e&&e.detail)||(e&&ERR[e.error])||'Could not save. Please try again.'}

  /* ---------- fleet (dual GPS per bus), used by admin.js tables ---------- */
  function fleet(){return FLEET}
  function trackingCell(b){
    if(!b)return '<span class="mut">-</span>';
    var st=b.status,src=b.source,h=b.hardware||{},p=b.phone||{};
    var head=st==='live'?'<span class="gsrc'+(src==='phone'?' phone':'')+'">'+esc(SR.srcName(src))+'</span>':st==='last_known'?'<span class="gsrc last">Last known · '+esc(SR.srcName(src))+'</span>':'<span class="gsrc none">No location yet</span>';
    return head+'<span class="mut">Tracker: '+esc((HW[h.status]||[0,h.status])[1])+(h.lastFixAt?' · fix '+esc(SR.ago(h.lastFixAt)):'')+'</span>'
      +'<span class="mut">Phone: '+(p.status==='active'?'Active':'Inactive')+(p.lastAt?' · '+esc(SR.ago(p.lastAt)):'')+'</span>'
      +'<span class="mut">Updated: '+(b.recordedAt?esc(SR.when(b.recordedAt)):'never')+'</span>'
      +'<select data-src="'+b.id+'" aria-label="GPS source for '+esc(b.busNumber)+'" style="margin-top:6px"><option value="auto"'+(b.mode==='auto'?' selected':'')+'>Auto: tracker first, phone backup</option><option value="hardware"'+(b.mode==='hardware'?' selected':'')+'>Tracker only</option><option value="phone"'+(b.mode==='phone'?' selected':'')+'>Phone only</option></select>';
  }
  function deviceCell(b){
    var h=b&&b.hardware;
    if(!h||!h.installed)return '<span class="mut">None</span><button type="button" class="link" data-goto-dev>Assign a tracker</button>';
    return '<b>'+esc(h.label||'Tracker')+'</b><span class="mut dev-imei">'+esc(h.imei||'')+'</span>'+pill(h.status);
  }
  function locationCell(b){
    if(!b||b.lat==null)return '<span class="mut">No location yet</span>';
    return mapLink(b.lat,b.lng)+'<span class="mut">'+(b.status==='live'?Math.round(b.speed||0)+' km/h · ':'Last known · ')+esc(SR.ago(b.recordedAt))+'</span>';
  }
  document.addEventListener('change',function(e){var t=e.target;if(!t.dataset||!t.dataset.src)return;
    SRF.setGpsSource(t.dataset.src,t.value).then(function(r){SR.toast('GPS source set to '+{auto:'automatic',hardware:'tracker only',phone:'phone only'}[t.value]+'.');loadFleet()},function(e){SR.toast(why(e),true)})});
  document.addEventListener('click',function(e){if(e.target.closest('[data-goto-dev]')){location.hash='devices'}});
  function loadFleet(){return SRF.busesLive().then(function(d){FLEET.list=d.buses||[];FLEET.byId={};FLEET.list.forEach(function(b){FLEET.byId[b.id]=b});
    if(w.SRADMIN&&SRADMIN.onFleet)SRADMIN.onFleet()},function(){})}

  /* ---------- devices ---------- */
  function busOptions(sel){var h='<option value="">Not assigned</option>';SR.ROUTES.forEach(function(r){if(r.dbId)h+='<option value="'+r.dbId+'"'+(String(sel)===String(r.dbId)?' selected':'')+'>'+esc(r.bus)+' ('+esc(r.id)+')</option>'});return h}
  function renderDevices(){
    var tb=$('gdb');if(!tb||busy('gdb'))return;
    var on=DEV.filter(function(d){return d.status==='online'}).length;
    $('gdSum').textContent=DEV.length+' registered · '+on+' online';
    tb.innerHTML=DEV.map(function(d){
      var power=[d.voltage!=null?(+d.voltage).toFixed(1)+' V':d.voltageLevel!=null?'Battery '+d.voltageLevel+'/6':null,d.gsmSignal!=null?'GSM '+d.gsmSignal+'/4':null,d.acc!=null?'ACC '+(d.acc?'on':'off'):null].filter(Boolean).join(' · ')||'-';
      return '<tr><td><b>'+esc(d.label||'Tracker')+'</b><span class="mut dev-imei">'+esc(d.imei)+'</span><span class="mut">'+esc(d.model||'')+(d.firmware?' · '+esc(d.firmware):'')+(d.simNumber?' · SIM '+esc(d.simNumber):'')+'</span></td>'
        +'<td><select data-dev-bus="'+d.id+'" aria-label="Bus for tracker '+esc(d.imei)+'">'+busOptions(d.busId)+'</select></td>'
        +'<td>'+pill(d.status)+'<span class="mut">'+(d.connection==='online'?'Connected':d.connection==='never'?'Never connected':'Disconnected')+(d.gpsFixed!=null?' · GPS '+(d.gpsFixed?'fixed':'no fix'):'')+(d.satellites!=null?' · '+d.satellites+' sats':'')+'</span>'+(d.lastAlarm?'<span class="mut">Last alarm: '+esc(d.lastAlarm)+' '+esc(SR.ago(d.lastAlarmAt))+'</span>':'')+'</td>'
        +'<td>'+(d.lastSeenAt?esc(SR.when(d.lastSeenAt)):'<span class="mut">Never</span>')+(d.lastPacketType?'<span class="mut">'+esc(d.lastPacketType)+(d.lastIp?' from '+esc(d.lastIp):'')+'</span>':'')+'</td>'
        +'<td>'+(d.lastLat!=null?mapLink(d.lastLat,d.lastLng)+'<span class="mut">'+(d.lastSpeed!=null?Math.round(d.lastSpeed)+' km/h · ':'')+esc(SR.ago(d.lastFixAt))+'</span>':'<span class="mut">No fix received</span>')+'</td>'
        +'<td>'+esc(power)+'</td>'
        +'<td><div class="acts"><button type="button" class="btn ghost sm" data-dev-hist="'+d.id+'">History</button><button type="button" class="btn ghost sm" data-dev-tz="'+d.id+'" title="Clock time zone: '+(d.tzOffsetMinutes||0)+' min from UTC">Clock</button><button type="button" class="btn '+(d.active?'ghost ':'')+'sm" data-dev-act="'+d.id+'">'+(d.active?'Deactivate':'Activate')+'</button><button type="button" class="btn danger sm" data-dev-del="'+d.id+'">Remove</button></div></td></tr>'}).join('')
      ||'<tr><td colspan="7">'+SR.empty('people','No GPS devices','Register a tracker with the form above.')+'</td></tr>';
    var bs=$('gdBus');if(bs&&!busy('gdf')){var v=bs.value;bs.innerHTML=busOptions(v)}
  }
  function renderUnknown(){var ul=$('gdu');if(!ul)return;
    ul.innerHTML=UNK.map(function(u){return '<li><span class="ic rst">?</span><div><b class="dev-imei">'+esc(u.imei)+'</b><span>'+esc(u.reason||'unknown')+' · '+u.attempts+' attempt'+(u.attempts===1?'':'s')+' · last from '+esc(u.lastIp||'-')+'</span></div><div style="text-align:right"><time>'+esc(SR.ago(u.lastSeen))+'</time><br>'+(u.reason==='unknown IMEI'?'<button type="button" class="btn ghost sm" data-dev-reg="'+esc(u.imei)+'" style="margin-top:8px">Register</button>':'')+'</div></li>'}).join('')
      ||'<li style="display:block;padding:0;border:0;background:none">'+SR.empty('bell','No unknown devices','Trackers that are not registered will be listed here.')+'</li>'}
  function loadDevices(){return Promise.all([SRF.devices().then(function(a){DEV=a},function(){}),SRF.unknownDevices().then(function(a){UNK=a},function(){})]).then(function(){renderDevices();renderUnknown()})}

  function assign(id,busId,force){
    return SRF.updateDevice(id,{busId:busId===''?null:+busId,force:!!force}).then(function(){SR.toast(busId===''?'Tracker unassigned.':'Tracker assigned to the bus.');loadDevices();loadFleet()},function(e){
      if(e&&e.error==='bus_has_device'){if(confirm('That bus already has tracker '+(e.imei||'')+'. Move it off that bus and assign this one?'))return assign(id,busId,true)}
      else SR.toast(why(e),true);loadDevices()})}
  document.addEventListener('change',function(e){var t=e.target;if(t.dataset&&t.dataset.devBus){t.blur();assign(t.dataset.devBus,t.value)}});
  document.addEventListener('click',function(e){var b=e.target.closest('[data-dev-act],[data-dev-del],[data-dev-hist],[data-dev-reg],[data-dev-tz]');if(!b)return;
    var id=b.dataset.devAct||b.dataset.devDel||b.dataset.devHist||b.dataset.devTz,d=DEV.filter(function(x){return String(x.id)===String(id)})[0];
    if(b.dataset.devReg){$('gdImei').value=b.dataset.devReg;$('gdLabel').focus();SR.toast('IMEI filled in. Add a name and press Register device.');return}
    if(!d)return;
    if(b.dataset.devAct){SRF.updateDevice(d.id,{active:!d.active}).then(function(){SR.toast(d.active?'Tracker deactivated: its data is no longer accepted.':'Tracker activated.');loadDevices();loadFleet()},function(e){SR.toast(why(e),true)})}
    if(b.dataset.devDel){if(!confirm('Remove tracker '+d.imei+'? Its saved location history is kept (with the IMEI).'))return;
      SRF.deleteDevice(d.id).then(function(){SR.toast('Tracker removed.');loadDevices();loadFleet()},function(e){SR.toast(why(e),true)})}
    if(b.dataset.devHist)history(d);
    if(b.dataset.devTz){var v=prompt('Time zone of this tracker\'s clock, in minutes from UTC.\n0 = the tracker sends UTC (GT06 default). 300 = the tracker was set to Pakistan time (UTC+5).\nCheck it once with the History button: the fix time should match the real time.',String(d.tzOffsetMinutes||0));
      if(v===null)return;SRF.updateDevice(d.id,{tzOffsetMinutes:+v}).then(function(){SR.toast('Tracker clock time zone saved.');loadDevices()},function(e){SR.toast(why(e),true)})}});
  function history(d){
    var dl=$('gdDlg');if(!dl){dl=document.createElement('dialog');dl.id='gdDlg';dl.className='wide';document.body.appendChild(dl);dl.addEventListener('click',function(e){if(e.target===dl)dl.close()})}
    dl.innerHTML='<div class="db"><h3>'+esc(d.label||'Tracker')+' · '+esc(d.imei)+'</h3><p>Loading history...</p></div>';dl.showModal();
    Promise.all([SRF.deviceHistory(d.id,50),SRF.deviceEvents(d.id,30)]).then(function(r){
      var fx=r[0],ev=r[1];
      dl.innerHTML='<div class="db"><h3>'+esc(d.label||'Tracker')+' · <span class="dev-imei">'+esc(d.imei)+'</span></h3>'
        +'<p>Latest '+fx.length+' GPS positions received from this tracker (newest first).</p><div class="hist-wrap"><table class="hist-tbl"><thead><tr><th>Fix time</th><th>Received</th><th>Bus</th><th>Position</th><th>Speed</th><th>Sats</th></tr></thead><tbody>'
        +(fx.map(function(x){return '<tr><td>'+esc(SR.clock(x.recordedAt))+(x.historical?' <small>(re-sent)</small>':'')+'</td><td>'+esc(SR.clock(x.receivedAt))+'</td><td>'+esc(x.busNumber||'-')+'</td><td>'+mapLink(x.lat,x.lng)+'</td><td>'+(x.speed==null?'-':Math.round(x.speed)+' km/h')+'</td><td>'+(x.satellites==null?'-':x.satellites)+'</td></tr>'}).join('')||'<tr><td colspan="6">No positions received yet.</td></tr>')
        +'</tbody></table></div><h3 style="margin-top:18px;font-size:17px">Connection log</h3><div class="hist-wrap"><table class="hist-tbl"><thead><tr><th>Time</th><th>Event</th><th>Detail</th><th>From</th></tr></thead><tbody>'
        +(ev.map(function(x){return '<tr><td>'+esc(SR.clock(x.at))+'</td><td>'+esc(x.event)+'</td><td>'+esc(x.detail||'')+'</td><td>'+esc(x.ip||'')+'</td></tr>'}).join('')||'<tr><td colspan="4">No events yet.</td></tr>')
        +'</tbody></table></div><div class="acts" style="margin-top:16px"><button type="button" class="btn ghost" id="gdClose">Close</button></div></div>';
      $('gdClose').onclick=function(){dl.close()}},function(e){dl.innerHTML='<div class="db"><h3>History</h3><p>'+esc(why(e))+'</p><div class="acts"><button type="button" class="btn ghost" onclick="this.closest(\'dialog\').close()">Close</button></div></div>'})}
  function bindForm(){
    var f=$('gdf');if(!f)return;
    f.addEventListener('submit',function(e){e.preventDefault();
      var imei=$('gdImei').value.replace(/\s+/g,'');
      if(!/^\d{15}$/.test(imei)){SR.toast('Enter the 15-digit IMEI printed on the tracker (send IMEI# by SMS to read it).',true);$('gdImei').focus();return}
      var btn=f.querySelector('button[type=submit]');btn.disabled=true;
      SRF.addDevice({imei:imei,label:$('gdLabel').value.trim()||'J16 tracker',simNumber:$('gdSim').value.trim(),busId:$('gdBus').value===''?null:+$('gdBus').value})
        .then(function(){f.reset();SR.toast('Tracker registered.');loadDevices();loadFleet()},function(e){SR.toast(why(e),true)}).then(function(){btn.disabled=false})})}

  /* ---------- real alert thresholds (replaces the old "preview" settings) ---------- */
  function thresholds(){
    var host=null;document.querySelectorAll('main .panel').forEach(function(p){var h=p.querySelector('h2');if(h&&h.textContent.trim()==='Alert rules')host=p});
    if(!host)return;
    SRF.gpsConfig().then(function(c){var g=c.gps,a=c.alerts,row=function(k,v){return '<div class="srow"><label>'+k+'</label><b>'+esc(v)+'</b></div>'};
      host.innerHTML='<h2>Alert rules</h2><p class="sample">These are the values the server is using now. Change them in the server <code>.env</code> file (see README, "GPS settings") and restart the server.</p>'
        +row('Speed limit',a.speedLimitKmh+' km/h')+row('Over-speed alert repeats at most every',Math.round(a.overspeedCooldownMs/60000)+' min')
        +row('Tracker GPS counts as fresh for',g.hardwareFreshMs/1000+' s')+row('Phone GPS counts as fresh for',g.phoneFreshMs/1000+' s')
        +row('Tracker counts as connected for',g.deviceOnlineMs/1000+' s after its last packet')+row('Unexpected stop alert after',Math.round(a.stoppageMs/60000)+' min')
        +row('GPS lost alert after',Math.round(a.gpsLostMs/60000)+' min')+row('Tracker offline alert after',Math.round(a.deviceOfflineMs/60000)+' min')
        +row('Tracker TCP port',c.tcpPort)},function(){host.querySelector('.sample').textContent='Could not load the server alert settings.'})}

  w.SRGPS={fleet:fleet,trackingCell:trackingCell,deviceCell:deviceCell,locationCell:locationCell,loadFleet:loadFleet,
    start:function(){if(started)return;started=true;bindForm();loadFleet();loadDevices();setInterval(loadFleet,3000);setInterval(loadDevices,6000);setTimeout(thresholds,800)}};
})(window);
