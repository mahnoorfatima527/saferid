/* student dashboard */
SRF.guard('student',function(){
var U=SR.chrome('Student',{user:'CIT023',role:'Student / Parent'});
document.getElementById('gr').textContent=SR.greet();
document.getElementById('nm').textContent=SRF.live?String(U.user).split(' ')[0]:'Student';
SR.watch();if(U.stop!==undefined&&U.stop!==''&&+U.stop>=0&&+U.stop<4)SR.setStop(+U.stop);
var sel=document.getElementById('routeSel'),cb=document.getElementById('cb'),idx=Math.max(0,SR.ROUTES.findIndex(function(r){return r.id===U.busId})),map,hist=[],lastSay=0;
SR.ROUTES.forEach(function(r,i){var o='<option value="'+i+'">'+r.bus+' · Route '+r.id+'</option>';sel.insertAdjacentHTML('beforeend',o);cb.insertAdjacentHTML('beforeend',o)});
sel.value=idx;cb.value=idx;
function build(){map=new SR.LiveMap(document.getElementById('map'),[idx],{mine:true,labels:true,popup:true});map.run();hist=[]}
sel.addEventListener('change',function(){idx=+sel.value;cb.value=sel.value;build()});build();
function steps(i){var r=SR.ROUTES[i],F=SR.FR,M=SR.MINE;return [['Left the depot',.02],['Passed '+r.stops[1],F[1]],['Passed '+r.stops[2],F[2]],['Near your stop, '+r.stops[M],F[M]-.08],['Arrived at your stop',F[M]],['Reached college',F[4]]]}
SR.tick(function(){
  var t=Date.now(),s=SR.state(idx,t),r=SR.ROUTES[idx];
  document.getElementById('busn').textContent=r.bus;
  document.getElementById('elbl').textContent=s.offline&&SRF.live?'Bus is not sharing its location right now':s.toStop?'Arriving at your stop':(s.toCollege?'Reaching college':'Next trip begins soon');
  var m=Math.max(0,Math.round(s.eta));SR.tween(document.getElementById('emin'),m,0);
  SR.tween(document.getElementById('edist'),Math.max(0,s.rem),1,' km');
  var sp=document.getElementById('espd');SR.tween(sp,s.speed,0,' km/h');sp.className=s.over?'warn':'';
  document.getElementById('erte').textContent=r.id;document.getElementById('enext').textContent=s.next;
  document.getElementById('rg').style.strokeDashoffset=(477.5*(1-s.p)).toFixed(1);
  hist.push(s.speed);if(hist.length>40)hist.shift();SR.spark(document.getElementById('spk'),hist,SR.LIMIT);
  var st=steps(idx),cur=-1,h='';st.forEach(function(x,k){if(s.p<x[1]&&cur<0)cur=k});
  st.forEach(function(x,k){h+='<li class="'+(s.p>=x[1]?'done':(k===cur?'cur':''))+'">'+x[0]+'</li>'});
  document.getElementById('tl').innerHTML=h;
  if(t-lastSay>30000){lastSay=t;document.getElementById('live').textContent=s.offline&&SRF.live?r.bus+' is not sharing its location right now.':r.bus+' will reach '+(s.toStop?'your stop':'the college')+' in about '+m+' minutes.'}
},1000);
document.getElementById('cf').addEventListener('submit',function(e){e.preventDefault();var t=document.getElementById('ct');
  if(!t.value.trim()){SR.toast('Please describe your complaint before submitting.',true);t.focus();return}
  SRF.add('complaints',{who:U.user||'CIT023',bus:SR.ROUTES[+cb.value].bus,text:t.value.trim()}).then(function(){loadMine()});
  t.value='';SR.toast('Thank you. Your complaint has been submitted to the admin staff.')});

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