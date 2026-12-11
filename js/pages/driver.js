/* driver dashboard */
SRF.guard('driver',function(){
var U=SR.chrome('Driver',{user:'driver03',role:'Driver'});
document.getElementById('gr').textContent=SR.greet();document.getElementById('nm').textContent='Driver';
SR.watch();
var RI=Math.max(0,SR.ROUTES.findIndex(function(r){return r.id===U.busId})),R=SR.ROUTES[RI],map=new SR.LiveMap(document.getElementById('map'),[RI],{labels:true,popup:true}),on=!SRF.live,warned=0,me={speed:0,lat:null,lng:null,t:0,pub:0,log:0},wid=null;map.run();
if(SRF.live&&!U.busId)SR.toast('No bus is assigned to your account yet. Please contact the transport office.',true);
/* real GPS: watch the phone's position and publish it about every 4 seconds */
function startGps(){
  if(!navigator.geolocation){SR.toast('This device cannot share its location.',true);return false}
  wid=navigator.geolocation.watchPosition(function(p){var c=p.coords,t=Date.now(),sp=c.speed!=null&&!isNaN(c.speed)?c.speed*3.6:null;
    if(sp===null&&me.lat!==null&&t>me.t){var dy=(c.latitude-me.lat)*111320,dx=(c.longitude-me.lng)*111320*Math.cos(c.latitude*Math.PI/180);sp=Math.hypot(dx,dy)/((t-me.t)/1000)*3.6}
    me.speed=Math.max(0,sp||0);me.lat=c.latitude;me.lng=c.longitude;me.t=t;
    if(t-me.pub>=4000&&U.busId){me.pub=t;SRF.publishLocation(U.busId,{lat:+c.latitude.toFixed(6),lng:+c.longitude.toFixed(6),speed:Math.round(me.speed),heading:Math.round(c.heading||0),on:true,driver:String(U.user||'')}).catch(function(){})}
  },function(){SR.toast('Location is blocked. Allow location access to share the bus position.',true)},{enableHighAccuracy:true,maximumAge:2000,timeout:15000});
  return true}
function stopGps(){if(wid!==null)navigator.geolocation.clearWatch(wid);wid=null;me.speed=0;if(U.busId)SRF.publishLocation(U.busId,{on:false,speed:0}).catch(function(){})}
function nextIdx(p){var k=0;while(k<R.stops.length-1&&p>=SR.FR[k])k++;return k}
function renderStops(p){var c=nextIdx(p),last=R.stops.length-1,h='';
  R.stops.forEach(function(n,k){h+='<li class="'+(k<c?'done':(k===c?'cur':''))+'"><span class="dot"></span><div><b>'+SR.esc(n)+'</b><span>'+(k===last?'Destination':'Stop '+(k+1))+'</span></div></li>'});
  document.getElementById('stops').innerHTML=h}
function tripStatus(){var t=document.getElementById('trip');if(!t)return;var txt,cls;
  if(!SRF.live){txt=on?'Trip in progress':'Trip ended';cls=on?'ok':'mut'}
  else if(!on){txt='Trip ended';cls='mut'}
  else if(!(me.t&&Date.now()-me.t<15000)){txt='Waiting for GPS';cls='mut'}
  else if(me.speed>3){txt='Trip in progress';cls='ok'}
  else{txt='Bus connected, waiting to move';cls='amber'}
  t.textContent=txt;t.className='pill '+cls}
/* the trip starts by itself: the phone's GPS detects the bus and sends its position */
if(SRF.live){if(U.busId){if(startGps())on=true}else SR.toast('No bus is assigned to your account yet. Please contact the transport office.',true)}
window.addEventListener('pagehide',function(){if(SRF.live&&on)stopGps()});
var last=-1;
SR.tick(function(){var t=Date.now(),s=SR.state(RI,t);var sp=on?(SRF.live?me.speed:s.speed):0;tripStatus();
  SR.tween(document.getElementById('gv'),sp,0);
  var a=document.getElementById('arc');a.style.strokeDashoffset=100-Math.min(100,sp/80*100);a.style.stroke=sp>SR.LIMIT?'#ff6b6b':(sp>SR.LIMIT-5?'#ffb84d':'#3ddc97');
  document.getElementById('gnote').textContent=sp>SR.LIMIT?'Over the 45 km/h limit. Please slow down.':'Speed limit on this route: 45 km/h';
  if(on&&sp>SR.LIMIT&&t-warned>30000){warned=t;SR.toast('Over-speed. Please reduce your speed.',true);SR.beep&&SR.beep('spd');if(SRF.live)SRF.add('alerts',{type:'spd',bus:R.bus,speed:Math.round(sp),who:String(U.user||'')}).catch(function(){})}
  var key=Math.floor(s.p*20);if(key!==last){last=key;renderStops(s.p)}
},1000);
document.getElementById('sos').addEventListener('click',function(){SR.sosDialog((U.user||'driver03')+' (driver)',R.bus)});
document.getElementById('callBtn').addEventListener('click',function(){
  if(!confirm('Call the transport office? They will be alerted that you need a call back.'))return;
  var dial=document.createElement('a');dial.href='tel:+923460602252';dial.click();
  var a={type:'call',who:(U.user||'driver03')+' (driver)',bus:R.bus},sent=false;
  function go(){if(sent)return;sent=true;SRF.add('alerts',a).then(function(){SR.toast('Call request sent to the transport office.')}).catch(function(){SR.toast('Could not send the call request. Please check the connection and try again.',true)})}
  if(navigator.geolocation){setTimeout(go,4000);navigator.geolocation.getCurrentPosition(function(p){a.lat=+p.coords.latitude.toFixed(5);a.lng=+p.coords.longitude.toFixed(5);go()},go,{timeout:3500,maximumAge:30000})}else go()
});
});