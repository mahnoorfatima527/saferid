/* admin dashboard */
SRF.guard('admin',function(){
SR.chrome('Admin',{user:'admin',role:'Admin'});
var AL=[],CM=[],BL=[],US=[],RQ=[],D=null,esc=SR.esc;
function stu(){return US.filter(function(u){return u.role==='student'}).map(function(u){return {uid:u.uid,id:u.roll||'-',name:u.name,dept:u.dept||'-',phone:u.phone||'-',stop:u.stop==null?'':u.stop,status:u.approved?'Approved':'Pending'}})}
function drivers(){return US.filter(function(u){return u.role==='driver'})}
function routeOpts(sel){return '<option value="">Not assigned</option><option value="'+GTG.ROUTE+'"'+(sel===GTG.ROUTE?' selected':'')+'>'+GTG.NAME+'</option>'}
function stopOpts(sel){return '<option value="">Stop not set</option>'+GTG.STOPS.map(function(n,i){return '<option value="'+i+'"'+(String(sel)===String(i)?' selected':'')+'>'+esc(GTG.stopLabel(i))+'</option>'}).join('')}
function info(){return D&&D.bus||{driver:'Atif Nawaz',driverPhone:'',conductor:'Syed Abdullah',conductorPhone:'03244567156'}}
function renderStudents(){if(document.getElementById('stb').contains(document.activeElement)&&document.activeElement.tagName==='SELECT'){return}var h='';
  stu().forEach(function(s,i){h+='<tr><td><b>'+esc(s.name)+'</b><span class="mut">'+esc(s.id)+' · '+esc(s.phone)+'</span></td><td>'+esc(s.dept)+'</td><td><b>GTG70</b> <select data-f="stop" data-u="'+s.uid+'" aria-label="Stop">'+stopOpts(s.stop)+'</select></td><td><span class="pill '+(s.status==='Approved'?'ok':'warn')+'">'+s.status+'</span></td><td style="text-align:right;white-space:nowrap">'+(s.status==='Pending'?'<button class="btn sm" data-a="ds" data-ok="1" data-i="'+i+'">Approve</button>':'<button class="btn danger sm" data-a="ds" data-i="'+i+'">Suspend</button>')+'</td></tr>'});
  document.getElementById('stb').innerHTML=h||'<tr><td colspan="5">'+SR.empty('people','No students yet','Students appear here after they sign up.')+'</td></tr>';kpis()}
function renderDrivers(){if(document.getElementById('drv').contains(document.activeElement)&&document.activeElement.tagName==='SELECT')return;var h='';drivers().forEach(function(u,i){h+='<tr><td><b>'+esc(u.name)+'</b><span class="mut">'+esc(u.phone||'-')+'</span></td><td><select data-f="busId" data-u="'+u.uid+'" aria-label="Bus">'+routeOpts(u.busId)+'</select></td><td><span class="pill '+(u.approved?'ok':'warn')+'">'+(u.approved?'Approved':'Pending')+'</span></td><td style="text-align:right"><button class="btn '+(u.approved?'danger ':'')+'sm" data-a="'+(u.approved?'dd':'da')+'" data-i="'+i+'">'+(u.approved?'Suspend':'Approve')+'</button></td></tr>'});
  document.getElementById('drv').innerHTML=h||'<tr><td colspan="4">'+SR.empty('people','No drivers yet','Drivers appear here after they sign up.')+'</td></tr>'}
function renderBuses(){var b=info();
  document.getElementById('bub').innerHTML='<tr><td><b>'+GTG.NAME+'</b></td><td>'+esc(GTG.STOPS[0]+' to '+GTG.STOPS[GTG.STOPS.length-1])+'<span class="mut">'+GTG.STOPS.length+' stops</span></td><td>'+esc(b.driver)+'</td><td>'+esc(b.driverPhone||'')+'</td><td><b>'+esc(b.conductor)+'</b><span class="mut">'+esc(b.conductorPhone)+'</span></td><td><span class="pill '+(D&&D.fresh?'ok':'mut')+'">'+(D&&D.fresh?'Live ('+D.source+')':'Waiting for tracker')+'</span></td></tr>';
  renderDrivers();kpis()}
/* one row for GTG70 */
function renderFleet(){var d=D,b=info(),live=d&&d.fresh;
  document.getElementById('fleet').innerHTML='<tr><td><b>'+GTG.NAME+'</b></td><td>'+esc(b.driver)+'</td><td>'+(live?Math.round(d.speed)+' km/h':'-')+'</td><td>'+esc(live?GTG.next(d):'-')+'</td><td><span class="pill '+(d&&d.moving?'ok':'mut')+'">'+GTG.status(d)+'</span>'+(live?'':'<span class="mut">No GPS signal</span>')+'</td></tr>';
  var over=live&&d.speed>SR.LIMIT;SR.status(document.getElementById('schip'),over||!live,'GTG70 is '+GTG.status(d).toLowerCase(),over?'GTG70 is above the speed limit':'Waiting for the GPS signal')}
/* stop positions; a box being typed in is never overwritten */
function renderStopTable(){var tb=document.getElementById('stopTb');
  if(!tb.children.length)tb.innerHTML=GTG.STOPS.map(function(n,i){return '<tr><td><b>'+esc(GTG.stopLabel(i))+'</b></td><td><input type="text" data-ll="'+i+'" placeholder="32.57000, 74.07500" style="width:100%;max-width:260px"></td><td style="text-align:right"><button type="button" class="btn ghost sm" data-a="sv" data-i="'+i+'">Save</button></td></tr>'}).join('');
  if(!D)return;D.stops.forEach(function(s,i){var x=tb.querySelector('[data-ll="'+i+'"]');if(x&&s.lat!=null&&document.activeElement!==x&&!x.dataset.dirty)x.value=s.lat+', '+s.lng})}
function alerts(){var a=AL.slice();return a.sort(function(x,y){return y.at-x.at})}
function item(a){var ic,t,d;
  if(a.type==='sos'){ic='<span class="ic sos">!</span>';t='SOS alert';d=esc(a.who)+' · '+esc(a.bus)+(a.lat!=null&&a.lng!=null?' · <a href="https://www.google.com/maps?q='+encodeURIComponent(a.lat)+','+encodeURIComponent(a.lng)+'" target="_blank" rel="noopener">View location</a>':'')}
  else if(a.type==='spd'){ic='<span class="ic spd">▲</span>';t='Over-speed alert';d=esc(a.bus)+' at '+a.speed+' km/h (limit '+SR.LIMIT+')'}
  else if(a.type==='call'){ic='<span class="ic call">&#9742;</span>';t='Call request';d=esc(a.who)+(a.bus?' · '+esc(a.bus):'')+(a.lat!=null&&a.lng!=null?' · <a href="https://www.google.com/maps?q='+encodeURIComponent(a.lat)+','+encodeURIComponent(a.lng)+'" target="_blank" rel="noopener">View location</a>':'')}
  else{ic='<span class="ic rst">↻</span>';t='Password reset requested';d=esc(a.who)+' · '+esc(a.phone)}
  return '<li>'+ic+'<div><b>'+t+'</b><span>'+d+'</span></div><time>'+SR.ago(a.at)+'</time></li>'}
function groupFeed(a){
  var g=[['sos','SOS alerts'],['call','Call requests'],['spd','Over-speed'],['rst','Password resets']],h='';
  g.forEach(function(x){
    var list=a.filter(function(q){return q.type===x[0]});
    if(!list.length)return;
    h+='<li class="grp"><div class="gh"><span>'+x[1]+'</span><b>'+list.length+'</b></div></li>';
    h+=list.slice(0,2).map(item).join('');
  });
  if(a.length)h+='<li class="vall"><button class="link" type="button" data-go-al>View all '+a.length+' alerts</button></li>';
  return h;
}
document.getElementById('feed1').addEventListener('click',function(e){if(e.target.closest('[data-go-al]'))document.querySelector('.tab[data-t="al"]').click()});
function renderAlerts(){var a=alerts(),e='<li style="display:block;padding:0;border:0;background:none">'+SR.empty('bell','All clear','SOS, over-speed and reset alerts will appear here.')+'</li>';
  document.getElementById('feed1').innerHTML=groupFeed(a)||e;document.getElementById('feed2').innerHTML=a.slice(0,50).map(item).join('')||e;
  var n=document.getElementById('nal');n.textContent=a.length;n.hidden=!a.length;kpis()}
function renderBusLog(){
  document.getElementById('blb').innerHTML=BL.map(function(x){return '<tr><td>'+new Date(x.at).toLocaleString('en-GB')+'</td><td><b>'+GTG.NAME+'</b></td><td>'+esc(x.driver||'-')+'</td><td>'+esc(Math.round(x.speed))+' km/h</td><td><a href="https://www.google.com/maps?q='+encodeURIComponent(x.lat)+','+encodeURIComponent(x.lng)+'" target="_blank" rel="noopener">View on map</a></td></tr>'}).join('')||'<tr><td colspan="5" class="mut">No records yet. They appear once the GPS tracker starts sending.</td></tr>'}
var CUR=null,CURI=-1;
function setTxt(id,v){var el=document.getElementById(id);if(el)el.textContent=v}
function on(id,ev,fn){var el=document.getElementById(id);if(el)el.addEventListener(ev,fn)}
function openComplaint(i){
  var d=document.getElementById("cmpDlg");
  if(!d){SR.toast("The complaint panel is missing. Replace admin.html, then reload with Ctrl+F5.",true);return}
  var x=CM[i];if(!x)return;CUR=x;CURI=i;
  setTxt("cdName",x.who||"-");setTxt("cdUser",x.username||"-");setTxt("cdRole",x.role||"-");
  setTxt("cdBus",x.bus||"-");setTxt("cdPhone",x.phone||"-");setTxt("cdEmail",x.email||"-");
  setTxt("cdAt",x.at?new Date(x.at).toLocaleString("en-GB"):"-");
  setTxt("cdText",x.text||"");
  document.getElementById("cdReply").value="";
  document.getElementById("cdRes").checked=true;
  if(d.showModal)d.showModal();
}
function closeCmp(){var d=document.getElementById("cmpDlg");if(d&&d.close)d.close()}
document.addEventListener("click",function(e){
  var t=e.target;
  if(t.closest("#cdX,#cdClose")){closeCmp();return}
  var tp=t.closest("[data-tpl]");
  if(tp){document.getElementById("cdReply").value=tp.getAttribute("data-tpl");return}
  var sb=t.closest("#cdSend");
  if(sb)sendReply(sb);
});
function sendReply(btn){
  var t=document.getElementById("cdReply").value.trim();
  if(!t){SR.toast("Write a reply first.",true);return}
  if(!CUR)return;
  var res=document.getElementById("cdRes").checked;
    btn.disabled=true;
  SRF.reply(CUR.id,{text:t,resolve:res}).then(function(r){
    var s=(r&&r.sent)||{},parts=[];
    if(s.sms)parts.push("text");if(s.email)parts.push("email");
    SR.toast(parts.length?"Reply sent to the student by "+parts.join(" and ")+".":"Reply saved. No text or email was sent. Check the SMS and email settings.");
    if(res){SRF.remove("complaints",CUR,CURI);renderComplaints()}
    closeCmp();
  }).catch(function(){SR.toast("Could not send the reply. Please try again.",true)}).finally(function(){btn.disabled=false});
}
function renderComplaints(){var c=CM;
  document.getElementById('cmp').innerHTML=c.map(function(x,i){return '<li><span class="ic cmp">✉</span><div><b>'+esc(x.bus)+' · '+esc(x.who)+'</b><span>'+esc(x.text)+'</span></div><div style="text-align:right"><time>'+SR.ago(x.at)+'</time><br><button class="btn ghost sm" data-a="op" data-i="'+i+'" style="margin-top:8px;margin-right:6px">View</button><button class="btn ghost sm" data-a="rc" data-i="'+i+'" style="margin-top:8px">Resolve</button></div></li>'}).join('')||'<li style="display:block;padding:0;border:0;background:none">'+SR.empty('mail','No complaints','Complaints sent by students will appear here.')+'</li>';kpis()}
function kpis(){var s=stu();SR.tween(document.getElementById('k1'),D&&D.fresh?1:0,0);
  SR.tween(document.getElementById('k2'),s.filter(function(x){return x.status==='Approved'}).length,0);document.getElementById('k2s').textContent=s.filter(function(x){return x.status==='Pending'}).length+' awaiting approval';
  SR.tween(document.getElementById('k3'),alerts().length,0);SR.tween(document.getElementById('k4'),CM.length,0)}
/* sign up requests */
function reqs(){var a=RQ.map(function(u){return Object.assign({},u,{key:u.id,st:u.status||'pending'})});
  return a.sort(function(x,y){return (y.createdAt||0)-(x.createdAt||0)})}
var RL={student:'Student',driver:'Transport faculty / driver',admin:'Admin'};
function row(k,v){return v?'<div><dt>'+k+'</dt><dd>'+esc(v)+'</dd></div>':''}
function renderRequests(){var all=reqs(),f=document.getElementById('rqf').value,n=all.filter(function(r){return r.st==='pending'}).length;
  var b=document.getElementById('nrq');b.textContent=n;b.hidden=!n;
  var l=all.filter(function(r){return f==='all'||r.st===f});
  document.getElementById('rql').innerHTML=l.map(function(r){var role=r.role==='student'?[['Department',r.dept],['Roll number',r.roll],['Bus',GTG.NAME],['Stop',r.stop==null?'':GTG.stopLabel(r.stop)],['Fee challan ID',r.challan]]:[['ID',r.sid],['Trade',r.trade],['Scale',r.scale]];
    var det=row('Father\'s name',r.father)+row('CNIC',r.cnic)+row('Mobile',r.phone)+row('Email',r.email)+row('Username issued',r.username)+role.map(function(x){return row(x[0],x[1])}).join('')+row('Submitted',r.createdAt?new Date(r.createdAt).toLocaleString('en-GB'):'');
    var acts=(r.st==='pending'||r.st==='declined'?'<button class="btn sm" data-a="ra" data-k="'+esc(r.key)+'">Approve and send login</button> ':'')+(r.st==='pending'?'<button class="btn danger sm" data-a="rd" data-k="'+esc(r.key)+'">Decline</button>':'')+(r.st==='approved'?'<span class="mut">Login created for this request. Delivery results appear when you approve. Manage the account under Students or Buses and crew.</span>':'');
    return '<li style="display:block"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center"><div style="display:flex;align-items:center;gap:14px">'+(r.photo?'<img src="'+esc(r.photo)+'" alt="Photo of '+esc(r.name||'')+'" style="width:56px;height:56px;border-radius:50%;object-fit:cover;border:2px solid #dcb868;flex:0 0 auto">':'<span style="width:56px;height:56px;border-radius:50%;display:inline-grid;place-items:center;border:2px solid #dcb868;background:rgba(220,184,104,.12);color:#dcb868;font:700 20px var(--f);flex:0 0 auto">'+esc((r.name||'?').charAt(0).toUpperCase())+'</span>')+'<div><b>'+esc(r.name||'-')+'</b> <span class="mut">'+esc(RL[r.role]||r.role)+'</span></div></div><span class="pill '+(r.st==='approved'?'ok':r.st==='declined'?'crit':'warn')+'">'+(r.st==='approved'?'Approved':r.st==='declined'?'Declined':'Pending')+'</span></div><dl class="rqd" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px 16px;margin:12px 0">'+det+'</dl><div>'+acts+'</div></li>'}).join('')||'<li style="display:block;padding:0;border:0;background:none">'+SR.empty('people','No requests here','New sign ups will appear in this list.')+'</li>'}
function sentLine(s){if(!s)return 'Send these details to the registered mobile number and email.';
  var n={email:'email',sms:'SMS',whatsapp:'WhatsApp'},ok=[],bad=[];Object.keys(n).forEach(function(k){if(s[k]==='sent')ok.push(n[k]);else if(s[k]==='failed')bad.push(n[k])});
  return (ok.length?'Sent automatically by '+ok.join(' and ')+'. ':'')+(bad.length?'Could not send by '+bad.join(' and ')+': use the buttons below. ':'')+(!ok.length&&!bad.length?'Automatic sending is not set up: use the buttons below. ':'')}
function dlg(r,c){var d=document.getElementById('credDlg');
  if(!d){d=document.createElement('dialog');d.id='credDlg';document.body.appendChild(d);d.addEventListener('click',function(e){if(e.target===d)d.close()})}
  var ph=String(r.phone||'').replace(/\D/g,''),msg='SafeRide: your request is approved.\nUsername: '+c.username+'\nPassword: '+c.password+'\nSign in at the SafeRide website.',
      wa='https://wa.me/'+ph+'?text='+encodeURIComponent(msg),sms='sms:+'+ph+'?&body='+encodeURIComponent(msg),ml='https://mail.google.com/mail/?view=cm&fs=1&to='+encodeURIComponent(r.email||'')+'&su='+encodeURIComponent('Your SafeRide login')+'&body='+encodeURIComponent(msg);
  d.innerHTML='<div class="db"><h3>Login created for '+esc(r.name)+'</h3><p>'+sentLine(c.sent)+' The password is shown only now and is not stored anywhere.</p>'
   +'<div class="kv"><span>Username</span><b id="cu">'+esc(c.username)+'</b></div><div class="kv"><span>Password</span><b id="cp">'+esc(c.password)+'</b></div>'
   +'<p class="mut">To: '+esc(r.phone||'-')+' · '+esc(r.email||'-')+'</p>'
   +'<div class="acts" style="flex-wrap:wrap"><a class="btn sm" target="_blank" rel="noopener" href="'+wa+'">WhatsApp</a><a class="btn sm" target="_blank" rel="noopener" href="'+ml+'">Email</a><button type="button" class="btn ghost sm" id="credCopy">Copy details</button><button type="button" class="btn ghost sm" id="credOk">Done</button></div></div>';
  d.querySelector('#credOk').onclick=function(){d.close()};
  d.querySelector('#credCopy').onclick=function(){var t=msg;try{navigator.clipboard.writeText(t).then(function(){SR.toast('Copied.')},function(){SR.toast('Copy failed. Select the text instead.',true)})}catch(e){SR.toast('Copy failed. Select the text instead.',true)}};
  d.showModal()}
function decide(key,ok){var r=reqs().filter(function(x){return String(x.key)===String(key)})[0];if(!r){console.error("Request not found for key",key);return SR.toast("Request not found. Refresh the page and try again.",true)}
  if(!ok)return SRF.decline(r.id).then(function(){SR.toast('Request declined.')}).catch(function(){SR.toast('Could not save. Please try again.',true)});
  SR.toast('Creating the login...');
  return SRF.issue(r).then(function(c){SR.toast('Request approved.');dlg(r,c)}).catch(function(e){SR.toast(e&&e.error==='roll_used'?'This roll number is already used by another student. Decline this request.':e&&e.error==='cnic_taken'?'This CNIC already has an account. Decline this request.':e&&e.error==='email_taken'?'This email is already used by another account. Decline this request.':e&&(e.status===401||e.status===403)?'You do not have permission. Sign in as an approved admin.':'Could not create the login. Please try again.',true)})}
document.getElementById('rqf').addEventListener('change',renderRequests);
/* tabs */
document.getElementById('tabs').addEventListener('click',function(e){var b=e.target.closest('.tab');if(!b)return;
  document.querySelectorAll('.tab').forEach(function(t){t.setAttribute('aria-selected',t===b)});
  ['ov','rq','st','bu','al','bl','cm'].forEach(function(k){document.getElementById('p-'+k).hidden=k!==b.dataset.t});if(b.dataset.t==='cm')renderComplaints();if(b.dataset.t==='bl')renderBusLog();if(b.dataset.t==='rq')renderRequests()});
/* actions */
document.addEventListener('change',function(e){var t=e.target;if(!t.dataset||!t.dataset.f)return;var d={};
  if(t.dataset.f==='busId')d.busId=t.value;else d.stop=t.value===''?null:+t.value;
  SRF.updateUser(t.dataset.u,d).then(function(){SR.toast('Saved.')}).catch(function(){SR.toast('Could not save. Please try again.',true)})});
document.addEventListener('input',function(e){if(e.target.dataset&&e.target.dataset.ll!==undefined)e.target.dataset.dirty=1});
document.addEventListener('click',function(e){var b=e.target.closest('[data-a]');if(!b)return;var i=+b.dataset.i,a=b.dataset.a;
  if(a==='ra'||a==='rd'){decide(b.dataset.k,a==='ra');return}
  if(a==='ds'||a==='da'||a==='dd'){var u=a==='ds'?stu()[i]:drivers()[i],ok=a==='da'||!!b.dataset.ok;
    SRF.updateUser(u.uid,{approved:ok,status:ok?'approved':'suspended'}).then(function(){SR.toast(ok?'Account approved.':'Account suspended.')}).catch(function(){SR.toast('Could not save. Please try again.',true)});return}
  if(a==='sv'){var x=document.querySelector('[data-ll="'+i+'"]'),m=x.value.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if(!m||Math.abs(+m[1])>90||Math.abs(+m[2])>180){SR.toast('Paste two numbers like 32.57000, 74.07500',true);return}
    SRF.setStop(i,+m[1],+m[2]).then(function(){delete x.dataset.dirty;SR.toast('Location saved for '+GTG.STOPS[i]+'.')}).catch(function(){SR.toast('Could not save. Please try again.',true)});return}
  if(a==='op'){openComplaint(i)}
  if(a==='rc'){SRF.remove('complaints',CM[i],i);renderComplaints();SR.toast('Complaint marked as resolved.')}});
document.getElementById('drvPanel').hidden=false;document.getElementById('clrA').hidden=false;
document.getElementById('clrA').addEventListener('click',function(){SRF.clear('alerts',AL);AL=[];renderAlerts();SR.toast('Stored alerts cleared.')});
/* live */
SRF.listUsers(function(a){US=a;renderStudents();renderDrivers()});SRF.listRequests(function(a){RQ=a;renderRequests()});
GTG.map(document.getElementById('map'),null);
GTG.watch(function(d){D=d;renderFleet();renderBuses();renderStopTable();kpis()});
renderFleet();renderStopTable();renderStudents();renderBuses();renderAlerts();renderRequests();setInterval(renderAlerts,30000);
SRF.list('alerts',function(a){AL=a;renderAlerts()});SRF.list('busLog',function(a){BL=a;renderBusLog()});
document.getElementById('clrB').addEventListener('click',function(){if(!confirm('Delete all saved bus records?'))return;SRF.clear('busLog',BL).then(function(){BL=[];renderBusLog();SR.toast('Records cleared.')}).catch(function(){SR.toast('Could not clear. Please try again.',true)})});
SRF.list('complaints',function(a){CM=a;renderComplaints();kpis()});
});