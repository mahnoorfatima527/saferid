/* driver dashboard: route, speed, SOS, and the phone GPS that backs up the bus GPS tracker */
SRF.guard('driver',function(){
var U=SR.chrome('Driver',{user:'driver03',role:'Driver'});
document.getElementById('gr').textContent=SR.greet();document.getElementById('nm').textContent='Driver';
SR.watch();
var RI=Math.max(0,SR.ROUTES.findIndex(function(r){return r.id===U.busId})),R=SR.ROUTES[RI]||{bus:'-',id:'',stops:[]},
  map=R.id?new SR.LiveMap(document.getElementById('map'),[RI],{labels:true,popup:true}):null,
  on=false,warned=0,me={speed:0,lat:null,lng:null,acc:null,t:0,pub:0,sentAt:0,err:null},wid=null,bus=null,perm='unknown';
if(map)map.run();
var $=function(id){return document.getElementById(id)};
var OFF_KEY='sr_share_off';
function offPref(){try{return localStorage.getItem(OFF_KEY)==='1'}catch(e){return false}}
function setOffPref(v){try{if(v)localStorage.setItem(OFF_KEY,'1');else localStorage.removeItem(OFF_KEY)}catch(e){}}
if(!U.busId)SR.toast('No bus is assigned to your account yet. Please contact the transport office.',true);
$('gBus').textContent=U.busId?R.bus+' · Route '+R.id:'Not assigned';

/* keep the phone screen awake while sharing, so the browser does not stop sending GPS (needs HTTPS) */
var wl=null;
function lockOn(){
  if(!('wakeLock' in navigator)){SR.toast('Keep this screen open and the phone plugged in while sharing.');return}
  navigator.wakeLock.request('screen').then(function(l){wl=l;l.addEventListener('release',function(){wl=null})}).catch(function(){})}
function lockOff(){if(wl){wl.release().catch(function(){});wl=null}}
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'&&wid!==null&&!wl)lockOn()});

/* location permission state (where the browser can tell us) */
function showPerm(){var t={granted:'Allowed',denied:'Blocked: allow location for this site in the browser settings',prompt:'Not asked yet',unknown:'Unknown',unsupported:'This browser has no GPS access'}[perm]||perm;
  $('gPerm').textContent=t;$('gPerm').style.color=perm==='denied'||perm==='unsupported'?'#ff6b6b':''}
if(!navigator.geolocation){perm='unsupported';showPerm()}
else if(navigator.permissions&&navigator.permissions.query){navigator.permissions.query({name:'geolocation'}).then(function(p){perm=p.state;showPerm();p.onchange=function(){perm=p.state;showPerm()}},function(){perm='unknown';showPerm()})}
else showPerm();
if(!window.isSecureContext)$('gNote').textContent='Phone GPS needs the site to be opened over https:// (or on localhost). The bus GPS tracker is not affected.';

/* real GPS: watch the phone's position and publish it about every 4 seconds */
function startGps(user){
  if(!U.busId){SR.toast('No bus is assigned to your account yet.',true);return false}
  if(!navigator.geolocation){perm='unsupported';showPerm();SR.toast('This device cannot share its location.',true);return false}
  me.err=null;
  function onFix(p){var c=p.coords,t=p.timestamp||Date.now(),sp=c.speed!=null&&!isNaN(c.speed)?c.speed*3.6:null;
    if(perm!=='granted'){perm='granted';showPerm()}
    if(sp===null&&me.lat!==null&&t>me.t){var dy=(c.latitude-me.lat)*111320,dx=(c.longitude-me.lng)*111320*Math.cos(c.latitude*Math.PI/180);sp=Math.hypot(dx,dy)/((t-me.t)/1000)*3.6}
    me.speed=Math.max(0,sp||0);me.lat=c.latitude;me.lng=c.longitude;me.acc=c.accuracy;me.t=t;me.err=null;
    if(Date.now()-me.pub>=4000){me.pub=Date.now();
      SRF.publishLocation(U.busId,{lat:+c.latitude.toFixed(6),lng:+c.longitude.toFixed(6),speed:Math.round(me.speed),heading:Math.round(c.heading||0),accuracy:Math.round(c.accuracy||0),ts:t,on:true})
        .then(function(r){me.sentAt=Date.now();if(r&&r.selected)me.sel=r.selected;if(Date.now()-(me.loaded||0)>3000){me.loaded=Date.now();loadBus()}},function(e){me.err=e&&e.offline?'Cannot reach the server; retrying':e&&e.reason?'Server rejected the position: '+e.reason:null})}
  }
  function onErr(err){
    if(err.code===1){perm='denied';showPerm();me.err='Location permission denied';SR.toast('Location is blocked. Allow location access to share the bus position.',true);stopGps(true)}
    else if(err.code===2){me.err='GPS position unavailable (no signal). Still trying...'}
    else me.err='Waiting for a GPS fix...';
  }
  wid=navigator.geolocation.watchPosition(onFix,onErr,{enableHighAccuracy:true,maximumAge:2000,timeout:15000});
  /* phones often stop calling watchPosition while the bus stands still: ask for a fresh fix every 5 s as well */
  clearInterval(me.poll);me.poll=setInterval(function(){if(wid!==null)navigator.geolocation.getCurrentPosition(onFix,function(){},{enableHighAccuracy:true,maximumAge:3000,timeout:10000})},5000);
  lockOn();on=true;
  if(user)setOffPref(false);
  return true}
function stopGps(silentPref){if(wid!==null)navigator.geolocation.clearWatch(wid);wid=null;clearInterval(me.poll);lockOff();me.speed=0;on=false;
  if(U.busId)SRF.publishLocation(U.busId,{on:false,speed:0}).catch(function(){});
  if(silentPref!==true)setOffPref(true)}
$('gToggle').addEventListener('click',function(){if(on){stopGps();SR.toast('Phone location sharing stopped. The bus GPS tracker keeps working.')}else if(startGps(true))SR.toast('Sharing this phone\'s location.')});

/* the bus's own status from the server: which source is selected, tracker state */
function loadBus(){if(!R.dbId)return;SRF.busLive(R.dbId).then(function(d){var first=!bus;bus=d;if(first&&typeof paintTrip==='function')paintTrip()},function(){})}
loadBus();setInterval(loadBus,5000);

function paintGps(){
  var t=Date.now(),phoneFresh=on&&me.t&&t-me.t<20000;
  $('gToggle').textContent=on?'Stop sharing location':'Start sharing location';$('gToggle').setAttribute('aria-pressed',on?'true':'false');
  $('gToggle').className='btn'+(on?' ghost':'');
  $('gPhone').innerHTML='<i class="gdot '+(phoneFresh?'on':on?'warn':'')+'"></i>'+(phoneFresh?'Active':on?'Waiting for GPS':'Inactive')+(me.err&&on?'<small>'+SR.esc(me.err)+'</small>':'');
  $('gCoord').innerHTML=me.lat!=null?me.lat.toFixed(5)+', '+me.lng.toFixed(5)+(me.acc!=null?'<small>accuracy about '+Math.round(me.acc)+' m</small>':''):'-';
  $('gSent').textContent=me.sentAt?SR.ago(me.sentAt):'-';
  var fr=bus?bus.freshness:'unavailable';$('gFresh').innerHTML='<span class="fresh '+fr+'">'+({live:'Live',stale:'Stale (last known)',unavailable:'Unavailable'}[fr]||fr)+'</span>'+(bus&&bus.recordedAt?'<small>'+SR.esc(SR.when(bus.recordedAt))+'</small>':'');
  var hw=bus&&bus.hardware,hs=hw?hw.status:'not_installed',hl={online:'Online',no_fix:'Connected, no GPS fix',offline:'Offline',not_installed:'No tracker in this bus (phone GPS only)',disabled:'Disabled'}[hs]||hs;
  $('gHw').innerHTML='<i class="gdot '+(hs==='online'?'on':hs==='no_fix'?'warn':hs==='offline'?'off':'')+'"></i>'+hl+(hw&&hw.lastFixAt?'<small>last fix '+SR.esc(SR.ago(hw.lastFixAt))+'</small>':'');
  var sel=bus?bus.source:null,st=bus?bus.status:'none',el=$('gSel');
  el.className='gsrc '+(st==='live'?(sel==='phone'?'phone':''):st==='last_known'?'last':'none');
  el.textContent=st==='live'?'Source: '+SR.srcName(sel):st==='last_known'?'Last known: '+SR.srcName(sel):'Source: none';
}

function nextIdx(p){var k=0;while(k<R.stops.length-1&&p>=SR.FR[k])k++;return k}
function renderStops(p){var c=nextIdx(p),last=R.stops.length-1,h='';
  R.stops.forEach(function(n,k){h+='<li class="'+(k<c?'done':(k===c?'cur':''))+'"><span class="dot"></span><div><b>'+SR.esc(n)+'</b><span>'+(k===last?'Destination':'Stop '+(k+1))+'</span></div></li>'});
  $('stops').innerHTML=h}
function tripStatus(){var t=$('trip');if(!t)return;var txt,cls,phoneFresh=on&&me.t&&Date.now()-me.t<15000,hwLive=bus&&bus.status==='live'&&bus.source==='hardware';
  if(!phoneFresh&&hwLive){txt='Tracked by the bus GPS tracker';cls='ok'}
  else if(!on){txt=bus&&bus.status==='live'?'Tracked':'Not sharing';cls='mut'}
  else if(!phoneFresh){txt='Waiting for GPS';cls='mut'}
  else if(me.speed>3){txt='Trip in progress';cls='ok'}
  else{txt='Bus connected, waiting to move';cls='amber'}
  t.textContent=txt;t.className='pill '+cls}
/* GPS permission is NOT requested on page load. Sharing starts when the driver presses "Start sharing location" or starts a
   trip that needs the phone (GBA895). After a page reload during a trip it resumes only if the browser already has permission. */
window.addEventListener('pagehide',function(){if(on)stopGps(true)});
var last=-1;
SR.tick(function(){var t=Date.now(),s=R.id?SR.state(RI,t):{p:0},phoneFresh=on&&me.t&&t-me.t<15000;
  var sp=phoneFresh?me.speed:(bus&&bus.status==='live'&&bus.speed!=null?bus.speed:0);
  tripStatus();paintGps();
  SR.tween($('gv'),sp,0);
  var a=$('arc');a.style.strokeDashoffset=100-Math.min(100,sp/80*100);a.style.stroke=sp>SR.LIMIT?'#ff6b6b':(sp>SR.LIMIT-5?'#ffb84d':'#3ddc97');
  $('gnote').textContent=sp>SR.LIMIT?'Over the '+SR.LIMIT+' km/h limit. Please slow down.':'Speed limit on this route: '+SR.LIMIT+' km/h';
  /* the warning sound stays on the phone; the over-speed ALERT is raised once by the server from the selected GPS source */
  if(sp>SR.LIMIT&&t-warned>30000){warned=t;SR.toast('Over-speed. Please reduce your speed.',true);SR.beep&&SR.beep('spd')}
  if(R.id&&!SR.LL[R.id]){if(last!=='nostops'){last='nostops';var all=R.allStops||[];
    $('stops').innerHTML=all.length?all.map(function(x,k){return '<li><span class="dot"></span><div><b>'+SR.esc(x.order+'. '+x.name)+'</b><span>'+(k===all.length-1?'Last stop':'Stop '+x.order)+'</span></div></li>'}).join('')+'<li><span class="dot"></span><div><span>Stop positions have not been entered yet, so progress along the route is not shown.</span></div></li>'
      :'<li class="cur"><span class="dot"></span><div><b>'+SR.esc(R.bus)+'</b><span>No stops are set up for this route yet.</span></div></li>'}}
  else{var key=Math.floor((s.status==='live'?s.p:0)*20);if(key!==last&&R.stops.length){last=key;renderStops(s.status==='live'?s.p:0)}}
},1000);
/* ================= trips ================= */
var TRIP=null,tripBusy=false;
function tripNeedsPhone(){return !bus||bus.trackingMethod!=='tracker_with_phone_backup'}
function paintTrip(){
  var on=!!TRIP;$('tripStartRow').hidden=on;$('tripEndRow').hidden=!on;
  $('tripPill').className='pill '+(on?'ok':'mut');$('tripPill').textContent=on?'Trip active':'No trip';
  $('tripTxt').textContent=on?TRIP.typeLabel+(TRIP.description?' · '+TRIP.description:''):'Not on a trip';
  $('tripSince').textContent=on?'since '+SR.clock(TRIP.startedAt)+' ('+SR.ago(TRIP.startedAt)+')':'';
  $('tripHelp').textContent=on?(tripNeedsPhone()?(wid!==null?'Parents of this bus can follow it live. Keep this page open.':'Your phone is the only GPS on this bus: press "Start sharing location" so parents and the office can see the bus.')
      :'Parents of this bus can follow it live. The GPS tracker reports the position; your phone is the backup.')
    :(tripNeedsPhone()?'Starting a trip asks for this phone\'s location (this bus has no GPS tracker). Parents see the bus only during a trip.':'Starting a trip lets the parents of this bus follow it. The GPS tracker reports the position; you can also share your phone as a backup.')}
function loadTrip(){return SRF.currentTrip().then(function(d){TRIP=d&&d.trip?d.trip:null;paintTrip();resume()},function(){})}
/* resume phone sharing after a reload, only during a trip and only when permission is already granted (no prompt) */
var resumed=false;
function resume(){if(resumed||!TRIP||wid!==null||offPref())return;resumed=true;
  if(!navigator.permissions||!navigator.permissions.query)return;
  navigator.permissions.query({name:'geolocation'}).then(function(p){if(p.state==='granted'&&tripNeedsPhone())startGps(false)},function(){})}
$('tripType').addEventListener('change',function(){$('tripDescWrap').hidden=this.value!=='other'});
function fixPayload(){return me.lat!=null&&Date.now()-me.t<60000?{lat:+me.lat.toFixed(6),lng:+me.lng.toFixed(6),ts:me.t}:{}}
function waitFix(ms){return new Promise(function(res){var t0=Date.now();(function chk(){if(me.lat!=null&&Date.now()-me.t<60000)return res(true);if(perm==='denied'||Date.now()-t0>ms)return res(false);setTimeout(chk,300)})()})}
$('tripStart').addEventListener('click',function(){
  if(tripBusy)return;if(!U.busId){SR.toast('No bus is assigned to your account yet.',true);return}
  var type=$('tripType').value,desc=$('tripDesc').value.trim(),btn=this;
  var go=function(){tripBusy=true;btn.disabled=true;
    SRF.startTrip(Object.assign({type:type,description:type==='other'?desc:''},fixPayload())).then(function(r){TRIP=r.trip;paintTrip();
      SR.toast('Trip started. '+(r.notified&&r.notified.users?r.notified.users+' parent account(s) notified.':'No students are assigned to this bus yet.'))},
    function(e){if(e&&e.error==='trip_active'){TRIP=e.trip;paintTrip();SR.toast('A trip is already active for this bus.')}else SR.toast(e&&e.offline?'Cannot reach the server. The trip was not started; try again.':'Could not start the trip.',true)})
    .then(function(){tripBusy=false;btn.disabled=false})};
  if(tripNeedsPhone()){
    if(!navigator.geolocation||!window.isSecureContext){if(confirm('This phone cannot share its location here (it needs https and a browser with GPS). Start the trip without a live location? Parents will see "location unavailable".'))go();return}
    $('tripHelp').textContent='Allow location when the browser asks…';
    if(wid===null&&!startGps(true)){return}
    waitFix(9000).then(function(ok){
      if(!ok&&perm==='denied'){if(confirm('Location is blocked, so parents and the office will not see the bus. Start the trip anyway?'))go();else paintTrip();return}
      if(!ok)SR.toast('No GPS fix yet; the trip starts and the position will follow when the phone finds it.');
      go()})
  }else go()});
$('tripEnd').addEventListener('click',function(){
  if(tripBusy||!confirm('End the trip? Parents will stop seeing the bus immediately.'))return;
  tripBusy=true;var btn=this;btn.disabled=true;
  SRF.endTrip(fixPayload()).then(function(){TRIP=null;paintTrip();
    if(wid!==null){stopGps(true);SR.toast('Trip ended. Phone location sharing stopped'+(tripNeedsPhone()?'.':'; the bus tracker keeps reporting to the office.'))}else SR.toast('Trip ended.')},
  function(e){if(e&&e.error==='no_active_trip'){TRIP=null;paintTrip();SR.toast('There was no active trip (it may have been ended by the office).')}else SR.toast(e&&e.offline?'Cannot reach the server. The trip is still active; try again.':'Could not end the trip.',true)})
  .then(function(){tripBusy=false;btn.disabled=false})});
loadTrip();setInterval(loadTrip,10000);setInterval(paintTrip,15000);

/* ================= SOS (manual emergency) ================= */
var INC=[['accident','Road accident'],['security','Hijacking / security threat'],['flat_tyre','Flat tyre'],['breakdown','Mechanical breakdown'],['medical','Medical emergency'],['other','Other serious incident']];
var sosSending=false,sosId=null;
function sosStatus(t,ok){var el=$('sosStatus');el.textContent=t;el.className='sos-status '+(ok===true?'ok':ok===false?'bad':'')}
function newKey(){var a=new Uint8Array(12);(window.crypto||{}).getRandomValues?crypto.getRandomValues(a):a.forEach(function(_,i){a[i]=Math.random()*256|0});return 'sos-'+Array.prototype.map.call(a,function(b){return ('0'+b.toString(16)).slice(-2)}).join('')}
function sosDialog(){
  var d=$('sosDlg2');if(!d){d=document.createElement('dialog');d.id='sosDlg2';document.body.appendChild(d)}
  d.innerHTML='<div class="db"><h3>Send an SOS emergency?</h3><p>The transport office is alerted immediately with your name, '+SR.esc(R.bus||'your bus')+', the time and the location.</p>'
    +'<div class="sos-types" role="radiogroup" aria-label="What happened">'+INC.map(function(x,k){return '<label><input type="radio" name="sosT" value="'+x[0]+'"'+(k===0?' checked':'')+'>'+x[1]+'</label>'}).join('')+'</div>'
    +'<label class="fld"><span>Details (optional)</span><input id="sosNote" type="text" maxlength="300" placeholder="e.g. near Jail Chowk, one student injured"></label>'
    +'<div class="acts"><button type="button" class="btn ghost" id="sosNo2">Cancel</button><button type="button" class="btn danger" id="sosYes2">Send SOS now</button></div></div>';
  var key=newKey();
  d.querySelector('#sosNo2').onclick=function(){d.close()};
  d.querySelector('#sosYes2').onclick=function(){if(sosSending)return;sosSending=true;this.disabled=true;
    var body={incidentType:(d.querySelector('input[name=sosT]:checked')||{}).value||'other',note:d.querySelector('#sosNote').value.trim(),clientKey:key};
    d.close();sosStatus('Sending SOS…');
    var send=function(loc){if(loc)Object.assign(body,loc);var tries=0;
      (function attempt(){SRF.sendSos(body).then(function(r){sosSending=false;sosId=r.id;
          sosStatus('SOS sent at '+SR.clock(r.emergency.createdAt)+'. The transport office has been alerted'+(r.locationRecorded?' with your location.':' (location not available).'),true);
          SR.toast('SOS sent. Stay safe; the office is responding.');pollSos()},
        function(e){if(e&&e.offline&&++tries<20){sosStatus('No connection. Retrying SOS ('+tries+')… keep this page open.',false);setTimeout(attempt,3000);return}
          sosSending=false;sosStatus(e&&e.status===429?'Too many SOS presses. Call the transport office.':'SOS could not be sent. Call the transport office now.',false)})})()};
    /* location: the phone's recent fix, or one quick attempt (the server falls back to the bus position) */
    if(me.lat!=null&&Date.now()-me.t<30000)send({lat:+me.lat.toFixed(6),lng:+me.lng.toFixed(6),accuracy:Math.round(me.acc||0),ts:me.t});
    else if(navigator.geolocation&&window.isSecureContext){var done=false,fin=function(l){if(done)return;done=true;send(l)};setTimeout(function(){fin(null)},3500);
      navigator.geolocation.getCurrentPosition(function(p){fin({lat:+p.coords.latitude.toFixed(6),lng:+p.coords.longitude.toFixed(6),accuracy:Math.round(p.coords.accuracy||0),ts:p.timestamp||Date.now()})},function(){fin(null)},{enableHighAccuracy:true,timeout:3000,maximumAge:30000})}
    else send(null)};
  d.showModal();d.querySelector('#sosYes2').focus()}
function pollSos(){SRF.mySos().then(function(a){var e=a.filter(function(x){return x.id===sosId})[0]||a[0];if(!e)return;
  if(e.status==='acknowledged')sosStatus('The transport office acknowledged your SOS ('+SR.ago(e.acknowledgedAt)+') and is responding.',true);
  else if(e.status==='resolved')sosStatus('Your SOS was resolved'+(e.resolutionNote?': '+e.resolutionNote:'.'),true);
  if(e.status!=='resolved')setTimeout(pollSos,5000)},function(){setTimeout(pollSos,8000)})}
SRF.mySos().then(function(a){var open=a.filter(function(x){return x.status!=='resolved'})[0];if(open){sosId=open.id;pollSos()}},function(){});
$('sos').addEventListener('click',sosDialog);
$('callBtn').addEventListener('click',function(){
  if(!confirm('Call the transport office? They will be alerted that you need a call back.'))return;
  var dial=document.createElement('a');dial.href='tel:+923460602252';dial.click();
  var a={type:'call',who:(U.user||'Driver')+' (driver)',bus:R.bus},sent=false;
  function go(){if(sent)return;sent=true;SRF.add('alerts',a).then(function(){SR.toast('Call request sent to the transport office.')}).catch(function(){SR.toast('Could not send the call request. Please check the connection and try again.',true)})}
  if(navigator.geolocation){setTimeout(go,4000);navigator.geolocation.getCurrentPosition(function(p){a.lat=+p.coords.latitude.toFixed(5);a.lng=+p.coords.longitude.toFixed(5);go()},go,{timeout:3500,maximumAge:30000})}else go()
});
});
