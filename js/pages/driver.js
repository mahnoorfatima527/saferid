/* driver dashboard: GTG70 */
SRF.guard('driver',function(me){
var U=SR.chrome('Driver',{user:'driver',role:'Driver'});
var $=function(i){return document.getElementById(i)};
$('gr').textContent=SR.greet();$('nm').textContent=String((me&&me.name)||'Driver').split(' ')[0];
var mine=!!(me&&me.busId===GTG.ROUTE),D=null,phone={speed:0,lat:null,lng:null,t:0,pub:0},wid=null,warned=0,sig='';
GTG.map($('map'),null);
if(!mine)SR.toast('GTG70 is not assigned to your account yet. Please contact the transport office.',true);

/* the phone's GPS is the backup when no tracker is sending */
function startGps(){
  if(wid!==null||!mine)return;
  if(!navigator.geolocation){SR.toast('This device cannot share its location.',true);return}
  wid=navigator.geolocation.watchPosition(function(p){var c=p.coords,t=Date.now(),sp=c.speed!=null&&!isNaN(c.speed)?c.speed*3.6:null;
    if(sp===null&&phone.lat!==null&&t>phone.t){var dy=(c.latitude-phone.lat)*111320,dx=(c.longitude-phone.lng)*111320*Math.cos(c.latitude*Math.PI/180);sp=Math.hypot(dx,dy)/((t-phone.t)/1000)*3.6}
    phone.speed=Math.max(0,sp||0);phone.lat=c.latitude;phone.lng=c.longitude;phone.t=t;
    if(t-phone.pub>=4000){phone.pub=t;SRF.sendLocation({lat:+c.latitude.toFixed(6),lng:+c.longitude.toFixed(6),speed:Math.round(phone.speed),heading:Math.round(c.heading||0)}).catch(function(){})}
  },function(){SR.toast('Phone location is blocked. Allow it, or rely on the bus GPS tracker.',true)},{enableHighAccuracy:true,maximumAge:2000,timeout:15000})}
function stopGps(){if(wid!==null)navigator.geolocation.clearWatch(wid);wid=null}

$('startT').onclick=function(){
  if(!mine){SR.toast('GTG70 is not assigned to your account yet.',true);return}
  SRF.trip('start').then(function(r){startGps();SR.toast(r.window?'Trip started. Students will be alerted as the bus approaches.':'Trip started. Arrival alerts are off at this time of day.')},function(){SR.toast('Could not start the trip. Please try again.',true)})};
$('endT').onclick=function(){
  if(!confirm('End this trip?'))return;stopGps();
  SRF.trip('end').then(function(){SR.toast('Trip ended.')},function(){SR.toast('Could not end the trip. Please try again.',true)})};

function renderStops(d){
  var k=JSON.stringify([d.order,d.reached,d.next,d.stops]);if(k===sig)return;sig=k;
  $('stops').innerHTML=GTG.progress(d).map(function(x,n){var s=d.stops[x.i];
    return '<li class="'+(x.done?'done':(x.cur?'cur':''))+'"><span class="dot"></span><div><b>'+SR.esc(x.name)+'</b><span>Stop '+(n+1)+' · R'+(x.i+1)+(s&&s.lat==null?' · location not saved':'')+'</span></div>'+(mine&&s&&s.lat==null?'<button type="button" class="btn ghost sm" data-here="'+x.i+'">Set here</button>':'')+'</li>'}).join('')}
/* standing at a stop, one tap saves its location */
$('stops').addEventListener('click',function(e){var b=e.target.closest('[data-here]');if(!b)return;var i=+b.dataset.here;
  if(!confirm('Is the bus at "'+GTG.STOPS[i]+'" right now? Its location will be saved.'))return;
  navigator.geolocation.getCurrentPosition(function(p){SRF.setStop(i,p.coords.latitude,p.coords.longitude).then(function(){SR.toast('Location saved for '+GTG.STOPS[i]+'.')},function(){SR.toast('Could not save. Please try again.',true)})},
    function(){SR.toast('Allow location access to save this stop.',true)},{enableHighAccuracy:true,timeout:15000,maximumAge:0})});

GTG.watch(function(d){
  D=d;mine=d.bus.assigned;renderStops(d);
  if(d.trip==='started')startGps();
  if(d.trip==='ended')stopGps();
  $('startT').hidden=d.trip==='started';$('endT').hidden=d.trip!=='started';
  var t=$('trip');t.textContent=d.moving?'On route':'Stopped';t.className='pill '+(d.moving?'ok':'amber');
  var sp=d.speed,b=d.bus,tel=function(p){return p?'<a href="tel:'+SR.esc(p)+'">'+SR.esc(p)+'</a>':'&mdash;'},kv=function(k,v){return '<div class="kv"><span>'+k+'</span><b>'+v+'</b></div>'};
  SR.tween($('gv'),sp,0);
  var a=$('arc');a.style.strokeDashoffset=100-Math.min(100,sp/80*100);a.style.stroke=sp>SR.LIMIT?'#ff6b6b':(sp>SR.LIMIT-5?'#ffb84d':'#3ddc97');
  $('gnote').textContent=sp>SR.LIMIT?'Over the 45 km/h limit. Please slow down.':'Speed limit on this route: 45 km/h';
  $('gsrc').textContent=d.source==='tracker'?'Speed from the bus GPS tracker':d.source==='phone'?'Speed from this phone\'s GPS (tracker not sending)':'No GPS signal yet';
  $('flD').innerHTML=kv('Bus',GTG.NAME)+kv('Driver',SR.esc(b.driver))+kv('Driver phone',tel(b.driverPhone))+kv('Conductor',SR.esc(b.conductor))+kv('Conductor phone',tel(b.conductorPhone));
  var now=Date.now();
  if(mine&&sp>SR.LIMIT&&now-warned>30000){warned=now;SR.toast('Over-speed. Please reduce your speed.',true);SR.beep&&SR.beep('spd');SRF.add('alerts',{type:'spd',bus:GTG.NUMBER,speed:Math.round(sp),who:String(U.user||'')}).catch(function(){})}
});
$('sos').addEventListener('click',function(){SR.sosDialog((U.user||'driver')+' (driver)',GTG.NUMBER)});
$('callBtn').addEventListener('click',function(){
  if(!confirm('Call the transport office? They will be alerted that you need a call back.'))return;
  var dial=document.createElement('a');dial.href='tel:+923460602252';dial.click();
  var a={type:'call',who:(U.user||'driver')+' (driver)',bus:GTG.NUMBER},sent=false;
  function go(){if(sent)return;sent=true;SRF.add('alerts',a).then(function(){SR.toast('Call request sent to the transport office.')}).catch(function(){SR.toast('Could not send the call request. Please check the connection and try again.',true)})}
  if(navigator.geolocation){setTimeout(go,4000);navigator.geolocation.getCurrentPosition(function(p){a.lat=+p.coords.latitude.toFixed(5);a.lng=+p.coords.longitude.toFixed(5);go()},go,{timeout:3500,maximumAge:30000})}else go()
});
});