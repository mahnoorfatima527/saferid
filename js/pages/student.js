/* student dashboard */
SRF.guard('student',function(){
var U=SR.chrome('Student',{user:'Student',role:'Student / Parent'});
document.getElementById('gr').textContent=SR.greet();
document.getElementById('nm').textContent=SRF.live?String(U.user).split(' ')[0]:'Student';
SR.watch();
/* parents only ever follow their own bus (the server returns nothing else) */
var sel=document.getElementById('routeSel'),cb=document.getElementById('cb'),own=SR.ROUTES.findIndex(function(r){return r.id===U.busId}),idx=Math.max(0,own),map,hist=[],lastSay=0;
SR.ROUTES.forEach(function(r,i){var o='<option value="'+i+'">'+SR.esc(r.bus)+'</option>';cb.insertAdjacentHTML('beforeend',o);if(i===idx)sel.insertAdjacentHTML('beforeend',o)});
sel.value=idx;cb.value=idx;
function build(){map=new SR.LiveMap(document.getElementById('map'),[idx],{mine:true,labels:true,popup:true});map.run();hist=[]}
if(own>=0)build();else document.getElementById('map').innerHTML='<p class="sample" style="padding:16px">No bus is assigned to your account yet. The transport office will assign one.</p>';

/* ---- assignment (locked) + change request ---- */
var A=null,ROUTES_PUB=null,$=function(i){return document.getElementById(i)};
function paintAssign(){if(!A)return;
  $('aBus').textContent=A.busNumber||'Not assigned';$('aStop').textContent=A.stopName?A.stopOrder+'. '+A.stopName:'Not assigned';
  var p=$('aPending');
  if(A.pending)p.innerHTML='<div class="trip-gate">Change requested '+SR.esc(SR.ago(A.pending.createdAt))+': '+SR.esc(A.pending.busNumber)+', stop '+A.pending.stopOrder+' ('+SR.esc(A.pending.stopName)+'). Waiting for the transport office. <button type="button" class="btn ghost sm" id="aCancel">Cancel request</button></div>';
  else if(A.lastDecision&&Date.now()-A.lastDecision.decidedAt<7*86400000)p.innerHTML='<div class="trip-gate">Your last request was <b>'+(A.lastDecision.status==='approved'?'approved':'not approved')+'</b>'+(A.lastDecision.adminNote?': '+SR.esc(A.lastDecision.adminNote):'.')+'</div>';
  else p.innerHTML='';
  $('aReq').hidden=!!A.pending;
  var c=$('aCancel');if(c)c.onclick=function(){SRF.cancelChange(A.pending.id).then(function(){SR.toast('Request cancelled.');loadAssign()},function(){SR.toast('Could not cancel.',true)})}}
function loadAssign(){return SRF.myAssignment().then(function(a){A=a;paintAssign()},function(){})}
$('aReq').addEventListener('click',function(){
  (ROUTES_PUB?Promise.resolve(ROUTES_PUB):SRF.publicRoutes().then(function(r){ROUTES_PUB=r;return r})).then(function(list){
    var d=$('acrDlg');if(!d){d=document.createElement('dialog');d.id='acrDlg';document.body.appendChild(d);d.addEventListener('click',function(e){if(e.target===d)d.close()})}
    d.innerHTML='<div class="db"><h3>Request a bus / stop change</h3><p>Now: '+SR.esc((A&&A.busNumber)||'not assigned')+(A&&A.stopName?', '+SR.esc(A.stopName):'')+'. The transport office decides; you are notified either way.</p>'
      +'<label class="fld"><span>Bus</span><select id="rqBus">'+list.map(function(b){return '<option value="'+b.id+'"'+(A&&b.id===A.busId?' selected':'')+'>'+SR.esc(b.busNumber)+(b.colour?' ('+SR.esc(b.colour)+')':'')+'</option>'}).join('')+'</select></label>'
      +'<label class="fld"><span>Stop</span><select id="rqStop"></select></label><label class="fld"><span>Reason</span><input id="rqWhy" type="text" maxlength="300" placeholder="e.g. we moved to Model Town"></label>'
      +'<div class="acts"><button type="button" class="btn ghost" id="rqX">Cancel</button><button type="button" class="btn" id="rqOk">Send request</button></div></div>';
    function stops(){var b=list.filter(function(x){return String(x.id)===d.querySelector('#rqBus').value})[0];d.querySelector('#rqStop').innerHTML=(b?b.stops:[]).map(function(s){return '<option value="'+s.id+'"'+(A&&s.id===A.stopId?' selected':'')+'>'+s.order+'. '+SR.esc(s.name)+'</option>'}).join('')}
    d.querySelector('#rqBus').onchange=stops;stops();
    d.querySelector('#rqX').onclick=function(){d.close()};
    d.querySelector('#rqOk').onclick=function(){var btn=this;btn.disabled=true;
      SRF.requestChange({busId:+d.querySelector('#rqBus').value,stopId:+d.querySelector('#rqStop').value,reason:d.querySelector('#rqWhy').value.trim()}).then(function(){d.close();SR.toast('Request sent to the transport office.');loadAssign()},
        function(e){SR.toast(e&&e.error==='same_assignment'?'That is already your bus and stop.':e&&e.error==='pending_exists'?'You already have a request waiting.':e&&e.error==='rate'?'Too many requests. Please try later.':'Could not send the request.',true)}).then(function(){btn.disabled=false})};
    d.showModal()},function(){SR.toast('Could not load the bus list.',true)})});
loadAssign();setInterval(loadAssign,30000);

/* ---- trip gate: the server only shares the bus location during an active trip ---- */
var BV=null;
function loadBV(){var r=SR.ROUTES[idx];if(own<0||!r||!r.dbId)return;SRF.busLive(r.dbId).then(function(v){BV=v;paintGate()},function(){})}
function paintGate(){var g=$('tripGate');if(!BV){g.textContent='Checking your bus…';return}
  if(BV.locationHidden){g.className='trip-gate';g.textContent=BV.message||'Bus has not started its trip.';
    for(var k in SR.LIVE)delete SR.LIVE[k];   /* the trip ended: drop any position still held by the page at once */
    return}
  var t=BV.trip||{},f=BV.freshness;g.className='trip-gate on';
  g.innerHTML='<b>'+SR.esc(BV.busNumber)+' is on a trip</b> ('+SR.esc({regular:'regular college route',fuel:'fuel / petrol',workshop:'workshop / maintenance',other:'other official movement'}[t.type]||'trip')+', since '+SR.esc(SR.clock(t.startedAt))+'). Location: <span class="fresh '+f+'">'+({live:'live',stale:'stale',unavailable:'unavailable'}[f]||f)+'</span>'+(BV.recordedAt?' · updated '+SR.esc(SR.ago(BV.recordedAt)):'')}
loadBV();setInterval(loadBV,5000);
if(window.SRINBOX)SRINBOX.onItems=function(items){var k=items[0]&&items[0].kind;if(k==='trip_started'||k==='trip_ended')loadBV();if(/^assignment/.test(k||''))loadAssign()};
function steps(i){var r=SR.ROUTES[i],F=SR.FR,M=SR.MINE;return [['Left the depot',.02],['Passed '+r.stops[1],F[1]],['Passed '+r.stops[2],F[2]],['Near your stop, '+r.stops[M],F[M]-.08],['Arrived at your stop',F[M]],['Reached college',F[4]]]}
function dash(id){var el=document.getElementById(id);el._v=undefined;el.textContent='--'}
SR.tick(function(){
  var t=Date.now(),s=SR.state(idx,t),r=SR.ROUTES[idx];if(!r)return;
  var live=s.status==='live',none=s.status==='none',eta=live&&s.geo;
  document.getElementById('busn').textContent=r.bus;
  if(BV&&BV.locationHidden){document.getElementById('busn').textContent=r.bus;document.getElementById('elbl').textContent=BV.message;['emin','edist','espd','enext'].forEach(dash);
    document.getElementById('sSrc').innerHTML='<span class="gsrc none">Hidden until the trip starts</span>';document.getElementById('sUpd').textContent='-';
    var sc0=document.getElementById('schip');if(sc0)SR.status(sc0,true,'',BV.message);return}
  document.getElementById('elbl').textContent=none?(BV&&BV.trip&&BV.trip.active?'Trip started; no location received yet':'No location received yet for this bus'):!live?'Last known location, '+SR.ago(s.seen):!s.geo?'Live on the map (arrival time needs this route\'s stops)':s.toStop?'Arriving at your stop':(s.toCollege?'Reaching college':'Next trip begins soon');
  var m=Math.max(0,Math.round(s.eta));
  if(eta){SR.tween(document.getElementById('emin'),m,0);SR.tween(document.getElementById('edist'),Math.max(0,s.rem),1,' km')}else{dash('emin');dash('edist')}
  var sp=document.getElementById('espd');if(live){SR.tween(sp,s.speed,0,' km/h');sp.className=s.over?'warn':''}else{dash('espd');sp.className=''}
  document.getElementById('erte').textContent=r.id;document.getElementById('enext').textContent=eta?s.next:'--';
  document.getElementById('rg').style.strokeDashoffset=(477.5*(1-(eta?s.p:0))).toFixed(1);
  /* GPS source and freshness: GPS tracker (primary) or driver phone (fallback) */
  var src=document.getElementById('sSrc');
  src.innerHTML=none?'<span class="gsrc none">No location yet</span>':'<span class="gsrc '+(live?(s.source==='phone'?'phone':''):'last')+'">'+SR.esc(SR.srcName(s.source))+(live?'':' (last known)')+'</span>';
  document.getElementById('sUpd').textContent=none?'Never':SR.when(s.seen);
  document.getElementById('sLim').textContent='Limit '+SR.LIMIT;
  var sc=document.getElementById('schip');if(sc)SR.status(sc,!live,'Your bus is live on the map',none?'No location received yet':'Bus location is not live right now');
  hist.push(live?s.speed:0);if(hist.length>40)hist.shift();SR.spark(document.getElementById('spk'),hist,SR.LIMIT);
  var st=steps(idx),cur=-1,h='';st.forEach(function(x,k){if(s.p<x[1]&&cur<0)cur=k});
  st.forEach(function(x,k){h+='<li class="'+(eta&&s.p>=x[1]?'done':(eta&&k===cur?'cur':''))+'">'+x[0]+'</li>'});
  document.getElementById('tl').innerHTML=h;
  if(t-lastSay>30000){lastSay=t;document.getElementById('live').textContent=!live?r.bus+' is not sharing a live location right now.':(eta?r.bus+' will reach '+(s.toStop?'your stop':'the college')+' in about '+m+' minutes.':r.bus+' is live on the map.')}
},1000);
document.getElementById('cf').addEventListener('submit',function(e){e.preventDefault();var t=document.getElementById('ct');
  if(!t.value.trim()){SR.toast('Please describe your complaint before submitting.',true);t.focus();return}
  var txt=t.value.trim();
  SRF.add('complaints',{who:U.user||'Student',bus:(SR.ROUTES[+cb.value]||{}).bus||'',text:txt}).then(function(){t.value='';SR.toast('Thank you. Your complaint has been submitted to the admin staff.');loadMine()},
    function(e){SR.toast(e&&e.offline?'Could not reach the server. Your complaint was not sent; please try again.':'Could not submit the complaint. Please try again.',true)})});

/* my complaints: shows the time sent, and an Edit button that is only there for the first 10 minutes */
var MINE=[],editing=null,WIN=600000,box=document.getElementById('mycm');
function hm(t){return new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}
function paintMine(){
  if(editing!==null)return;
  var now=Date.now();
  box.innerHTML=MINE.map(function(x){
    var can=x.can&&now-x.at<WIN;
    return '<li data-id="'+x.id+'"><span class="ic cmp">&#9993;</span><div><b>'+SR.esc(x.bus)+'</b><span>'+SR.esc(x.text)+'</span>'+(x.reply?'<div class="reply"><b>Office reply'+(x.replyAt?' · '+hm(x.replyAt):'')+'</b><span>'+SR.esc(x.reply)+'</span></div>':'')+'</div><div class="mt"><time>'+hm(x.at)+'</time>'+(can?'<button type="button" class="btn ghost sm" data-ed="'+x.id+'">Edit</button>':'')+'</div></li>'}).join('');
}
/* tell the student when the office has replied (once per reply) */
function checkReplies(){var k='sr_reply_seen:'+(U.user||''),seen=0,mx,fresh=0;try{seen=+localStorage.getItem(k)||0}catch(e){}mx=seen;
  MINE.forEach(function(x){if(x.replyAt&&x.replyAt>seen){fresh++;if(x.replyAt>mx)mx=x.replyAt}});
  if(fresh){try{localStorage.setItem(k,mx)}catch(e){}SR.toast('The office has replied to your complaint. You can read it in the Complaint tab.')}}
function loadMine(){return SRF.myComplaints().then(function(a){MINE=a;paintMine();checkReplies()},function(){})}
SRF.list('myComplaints',function(a){MINE=a;paintMine();checkReplies()});
setInterval(paintMine,10000);
box.addEventListener('click',function(e){
  var b=e.target.closest('button');if(!b)return;
  var li=b.closest('li'),id=li.dataset.id,x=MINE.filter(function(m){return String(m.id)===id})[0];if(!x)return;
  if(b.dataset.ed){
    editing=id;
    li.classList.add('editing');
    li.innerHTML='<div class="ed"><textarea maxlength="1000" aria-label="Edit your complaint">'+SR.esc(x.text)+'</textarea><div class="ea"><button type="button" class="btn sm" data-sv="1">Save</button><button type="button" class="btn ghost sm" data-cn="1">Cancel</button></div></div>';
    li.querySelector('textarea').focus();return}
  if(b.dataset.cn){editing=null;paintMine();return}
  if(b.dataset.sv){
    var v=li.querySelector('textarea').value.trim();
    if(!v){SR.toast('Your complaint cannot be empty.',true);return}
    b.disabled=true;
    SRF.editComplaint(id,{text:v}).then(function(){editing=null;SR.toast('Complaint updated.');return loadMine()},
      function(err){editing=null;SR.toast(err&&err.expired?'This complaint can no longer be edited.':'Could not save. Please try again.',true);return loadMine()})}
});
});