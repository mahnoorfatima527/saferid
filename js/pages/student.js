/* student dashboard */
SRF.guard('student',function(me){
var U=SR.chrome('Student',{user:'student',role:'Student / Parent'}),stop=me&&me.stop!=null?+me.stop:null;
document.getElementById('gr').textContent=SR.greet();
document.getElementById('nm').textContent=String((me&&me.name)||U.user).split(' ')[0];
document.getElementById('mystop').textContent=stop==null?'your stop is not set yet':'your stop: '+GTG.stopLabel(stop);
GTG.map(document.getElementById('map'),stop);
var cb=document.getElementById('cb'),hist=[],lastSay=0;
cb.innerHTML=GTG.STOPS.map(function(n,i){return '<label><input type="radio" name="cbus" value="'+i+'"'+(i===stop?' checked':'')+'> '+SR.esc(GTG.complaintLabel(i))+'</label>'}).join('');
function set(id,v){document.getElementById(id).textContent=v}
GTG.watch(function(d){
  var eta=d.me?d.me.eta:null,passed=stop!=null&&d.order.indexOf(stop)<=d.reached;
  set('busn',GTG.NAME);
  set('emin',eta==null?'--':eta);
  set('elbl',stop==null?'Ask the transport office to set your stop':!d.fresh?'Bus is not sharing its location right now':!d.window?'Arrival times show during the morning and evening trips':passed?'The bus has reached your stop':eta==null?'Arrival time not available yet':'Arriving at your stop');
  var dist=null,s=stop!=null&&d.stops[stop];
  if(d.fresh&&s&&s.lat!=null){var r=Math.PI/180,x=(s.lng-d.lng)*r*Math.cos((s.lat+d.lat)*r/2),y=(s.lat-d.lat)*r;dist=Math.hypot(x,y)*6371}
  set('edist',dist==null?'--':dist.toFixed(1)+' km');
  var sp=document.getElementById('espd');sp.textContent=d.fresh?Math.round(d.speed)+' km/h':'--';sp.className=d.speed>SR.LIMIT?'warn':'';
  set('erte',stop==null?'--':'R'+(stop+1));set('enext',GTG.next(d));
  document.getElementById('rg').style.strokeDashoffset=(477.5*(1-Math.max(0,d.reached+1)/GTG.STOPS.length)).toFixed(1);
  hist.push(d.speed);if(hist.length>14)hist.shift();SR.spark(document.getElementById('spk'),hist,SR.LIMIT);
  SR.status(document.getElementById('schip'),!d.moving,'GTG70 is on route','GTG70 is stopped');
  document.getElementById('tl').innerHTML=GTG.progress(d).map(function(x){return '<li class="'+(x.done?'done':(x.cur?'cur':''))+'">'+SR.esc(x.name)+(x.i===stop?' <b>(your stop)</b>':'')+'</li>'}).join('');
  var t=Date.now();if(t-lastSay>30000){lastSay=t;set('live','GTG70 is '+(d.moving?'on route':'stopped')+(eta!=null?'. It will reach your stop in about '+eta+' minutes.':'.'))}
});
document.getElementById('cf').addEventListener('submit',function(e){e.preventDefault();var t=document.getElementById('ct'),r=cb.querySelector('input:checked');
  if(!r){SR.toast('Please choose the route your complaint is about.',true);return}
  if(!t.value.trim()){SR.toast('Please describe your complaint before submitting.',true);t.focus();return}
  SRF.add('complaints',{bus:GTG.complaintLabel(+r.value),text:t.value.trim()}).then(function(){t.value='';SR.toast('Thank you. Your complaint has been submitted to the admin staff.');loadMine()},function(){SR.toast('Could not send your complaint. Please try again.',true)})});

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