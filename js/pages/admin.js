/* admin dashboard */
SRF.guard('admin',function(){
SR.chrome('Admin',{user:'admin',role:'Admin'});
var AL=[],CM=[],BL=[],US=[],RQ=[],S=SR.S,LV=SRF.live,esc=SR.esc,spd=[],lastSpd={};
var STU=[];   /* no sample students: everything comes from the server */
var BUS=[];
function stu(){if(LV)return US.filter(function(u){return u.role==='student'}).map(function(u){return {uid:u.uid,id:u.roll||'-',name:u.name,dept:u.dept||'-',phone:u.phone||'-',busId:u.busId||'',busDbId:u.busDbId||null,busNumber:u.busNumber||'',stopId:u.stopId||null,stopName:u.stopName||'',stop:u.stop==null?'':u.stop,status:u.approved?'Approved':'Pending'}});return S.get('sr_students',STU)}
function drivers(){return US.filter(function(u){return u.role==='driver'})}
function routeOpts(sel){var h='<option value="">Not assigned</option>';SR.ROUTES.forEach(function(r){h+='<option value="'+r.id+'"'+(sel===r.id?' selected':'')+'>'+esc(r.bus)+' ('+r.id+')</option>'});return h}
function stopOpts(rid,sel){var r=SR.ROUTES.filter(function(x){return x.id===rid})[0],h='<option value="">Stop</option>';if(r)r.stops.slice(0,4).forEach(function(n,k){h+='<option value="'+k+'"'+(String(sel)===String(k)?' selected':'')+'>'+esc(n)+'</option>'});return h}
function busFresh(r){var d=SR.LIVE[r.id];return !!d&&d.on!==false&&Date.now()-d.at<SR.STALE}function bus(){if(LV)return SR.ROUTES.map(function(r){var d=drivers().filter(function(u){return u.busId===r.id&&u.approved})[0];return {name:r.bus,route:r.id,dbId:r.dbId,driver:d?d.name:'-',phone:d?d.phone||'-':'-',live:busFresh(r)?1:0}});return S.get('sr_buses',BUS)}
function bsel(){var h='';bus().forEach(function(b){h+='<option>'+esc(b.name)+'</option>'});document.getElementById('sb').innerHTML=h}
function renderStudents(){var h='';
  if(LV){stu().forEach(function(s,i){h+='<tr><td><b>'+esc(s.name)+'</b><span class="mut">'+esc(s.id)+' · '+esc(s.phone)+'</span></td><td>'+esc(s.dept)+'</td><td>'+(s.busNumber?'<b>'+esc(s.busNumber)+'</b><span class="mut">'+(s.stopName?'Stop '+esc(s.stop)+' · '+esc(s.stopName):'No stop')+'</span>':'<span class="mut">Not assigned</span>')+'<span style="display:flex;gap:6px;margin-top:6px"><button type="button" class="btn ghost sm" data-as="'+s.uid+'">Change</button><button type="button" class="btn ghost sm" data-ah="'+s.uid+'">History</button></span></td><td><span class="pill '+(s.status==='Approved'?'ok':'warn')+'">'+s.status+'</span></td><td style="text-align:right;white-space:nowrap">'+(s.status==='Pending'?'<button class="btn sm" data-a="ap" data-i="'+i+'">Approve</button> ':'<button class="btn danger sm" data-a="ds" data-i="'+i+'">Suspend</button>')+'</td></tr>'});
    document.getElementById('stb').innerHTML=h||'<tr><td colspan="5">'+SR.empty('people','No students yet','Students appear here after they sign up.')+'</td></tr>';kpis();return}
  stu().forEach(function(s,i){h+='<tr><td><b>'+esc(s.name)+'</b><span class="mut">'+esc(s.id)+' · '+esc(s.phone)+'</span></td><td>'+esc(s.dept)+'</td><td>'+esc(s.bus)+'</td><td><span class="pill '+(s.status==='Approved'?'ok':'warn')+'">'+s.status+'</span></td><td style="text-align:right;white-space:nowrap">'+(s.status==='Pending'?'<button class="btn sm" data-a="ap" data-i="'+i+'">Approve</button> ':'')+'<button class="btn danger sm" data-a="ds" data-i="'+i+'">Delete</button></td></tr>'});
  document.getElementById('stb').innerHTML=h||'<tr><td colspan="5">'+SR.empty('people','No students yet','Add the first student using the form above.')+'</td></tr>';kpis()}
function renderDrivers(){if(!LV)return;var h='';drivers().forEach(function(u,i){h+='<tr><td><b>'+esc(u.name)+'</b><span class="mut">'+esc(u.phone||'-')+' · '+esc(u.sid||'')+'</span></td><td><select data-f="busId" data-u="'+u.uid+'" aria-label="Bus">'+routeOpts(u.busId)+'</select></td><td><span class="pill '+(u.approved?'ok':'warn')+'">'+(u.approved?'Approved':'Pending')+'</span></td><td style="text-align:right;white-space:nowrap"><button class="btn ghost sm" type="button" data-drv-reset="'+u.uid+'">Reset password</button> <button class="btn '+(u.approved?'danger ':'')+'sm" data-a="'+(u.approved?'dd':'da')+'" data-i="'+i+'">'+(u.approved?'Suspend':'Approve')+'</button></td></tr>'});
  document.getElementById('drv').innerHTML=h||'<tr><td colspan="4">'+SR.empty('people','No drivers yet','Create the driver accounts with the form above (or run npm run provision-drivers on the server).')+'</td></tr>'}
function renderBuses(){var h='',F=window.SRGPS?SRGPS.fleet().byId:{},a=document.activeElement,busy=a&&a.closest&&a.closest('#bub')&&a.tagName==='SELECT';
  bus().forEach(function(b,i){var f=F[b.dbId],nst=stu().filter(function(s){return s.busId===b.route}).length;
    h+='<tr><td><b>'+esc(b.name)+'</b>'+(f&&f.colour?'<span class="mut">'+esc(f.colour)+'</span>':'')+'</td><td>'+esc(b.route)+(LV&&b.dbId?'<span style="display:block;margin-top:6px"><button type="button" class="btn ghost sm" data-stops="'+b.dbId+'">Stops</button></span>':'')+'</td><td>'+esc(b.driver)+'<span class="mut">'+esc(b.phone)+'</span></td><td>'+(LV?nst:'-')+'</td><td>'+(window.SRGPS?SRGPS.deviceCell(f):'-')+'</td><td>'+(window.SRGPS?SRGPS.trackingCell(f):'<span class="pill '+(b.live?'ok':'mut')+'">'+(b.live?'Live':'Awaiting device')+'</span>')+'</td><td>'+(window.SRGPS?SRGPS.locationCell(f):'-')+(LV?'':'<button class="btn danger sm" data-a="db" data-i="'+i+'">Remove</button>')+'</td></tr>'});
  if(!busy)document.getElementById('bub').innerHTML=h||'<tr><td colspan="7">'+SR.empty('people','No buses yet','Add a bus with the form above.')+'</td></tr>';renderDrivers();bsel();kpis()}
function alerts(){var a=AL.concat(spd);return a.sort(function(x,y){return y.at-x.at})}
var GPSA={gps_lost:['GPS lost','⌁'],device_offline:['Tracker offline','⏻'],stoppage:['Unexpected stop','■'],invalid_gps:['Invalid GPS data','?'],power_cut:['Tracker power cut','⚡'],tamper:['Tracker tamper alarm','!']};
function item(a){var ic,t,d;
  if(a.type==='sos'){ic='<span class="ic sos">!</span>';t='SOS alert';d=esc(a.who)+' · '+esc(a.bus)+(a.lat!=null&&a.lng!=null?' · <a href="https://www.google.com/maps?q='+encodeURIComponent(a.lat)+','+encodeURIComponent(a.lng)+'" target="_blank" rel="noopener">View location</a>':'')}
  else if(a.type==='spd'){ic='<span class="ic spd">▲</span>';t='Over-speed alert';d=esc(a.bus)+' at '+a.speed+' km/h (limit '+SR.LIMIT+')'}
  else if(a.type==='call'){ic='<span class="ic call">&#9742;</span>';t='Call request';d=esc(a.who)+(a.bus?' · '+esc(a.bus):'')+(a.lat!=null&&a.lng!=null?' · <a href="https://www.google.com/maps?q='+encodeURIComponent(a.lat)+','+encodeURIComponent(a.lng)+'" target="_blank" rel="noopener">View location</a>':'')}
  else if(GPSA[a.type]){ic='<span class="ic '+(a.type==='power_cut'||a.type==='tamper'?'sos':'spd')+'">'+GPSA[a.type][1]+'</span>';t=GPSA[a.type][0];d=esc(a.bus||'-')+(a.detail?' · '+esc(a.detail):'')+(a.lat!=null&&a.lng!=null?' · <a href="https://www.google.com/maps?q='+encodeURIComponent(a.lat)+','+encodeURIComponent(a.lng)+'" target="_blank" rel="noopener">View location</a>':'')}
  else{ic='<span class="ic rst">↻</span>';t='Password reset requested';d=esc(a.who)+' · '+esc(a.phone)}
  if(a.type==='sos'&&a.source==='hardware')t='SOS from GPS tracker';
  if(a.type==='spd'&&a.detail)d+=' · '+esc(a.who||'');
  return '<li>'+ic+'<div><b>'+t+'</b><span>'+d+'</span></div><time>'+SR.ago(a.at)+'</time></li>'}
function groupFeed(a){
  var g=[['sos','SOS alerts'],['call','Call requests'],['spd','Over-speed'],['gps','GPS and tracker'],['rst','Password resets']],h='';
  g.forEach(function(x){
    var list=a.filter(function(q){return x[0]==='gps'?!!GPSA[q.type]:x[0]==='rst'?q.type==='reset':q.type===x[0]});
    if(!list.length)return;
    h+='<li class="grp"><div class="gh"><span>'+x[1]+'</span><b>'+list.length+'</b></div></li>';
    h+=list.slice(0,2).map(item).join('');
  });
  if(a.length)h+='<li class="vall"><button class="link" type="button" data-go-al>View all '+a.length+' alerts</button></li>';
  return h;
}

function renderAlerts(){var a=alerts(),e='<li style="display:block;padding:0;border:0;background:none">'+SR.empty('bell','All clear','SOS, over-speed and reset alerts will appear here.')+'</li>';
  var em=window.SROPS?SROPS.emergencies():[],emh=em.map(function(x){return '<li class="em"><span class="ic sos">!</span><div><b><span class="kind sos">SOS</span>'+esc(x.incident||'Emergency')+' · '+esc(x.bus||'-')+'</b><span>'+esc(x.reporter||'')+' · '+(x.status==='active'?'NOT acknowledged':'acknowledged, not resolved')+'</span></div><button class="link" type="button" data-go-al>Open</button></li>'}).join('');
  var html=emh+(groupFeed(a.filter(function(x){return x.status!=='resolved'&&x.status!=='recovered'}))||(emh?'':e)),f1=document.getElementById('feed1');if(f1._h!==html){f1._h=html;f1.innerHTML=html}kpis()}
function renderBusLog(){var f=document.getElementById('blf').value,l=BL.filter(function(x){return !f||x.bus===f});
  var bf=document.getElementById('blf');if(bf.options.length<2)SR.ROUTES.forEach(function(r){var o=document.createElement('option');o.value=r.id;o.textContent=r.bus+' ('+r.id+')';bf.appendChild(o)});
  document.getElementById('blb').innerHTML=l.map(function(x){return '<tr><td>'+new Date(x.at).toLocaleString('en-GB')+'</td><td><b>'+esc(x.busNumber||x.bus)+'</b></td><td>'+esc(x.driver||'-')+'</td><td>'+esc(x.speed)+' km/h</td><td>'+esc(SR.srcName(x.source))+'</td><td><a href="https://www.google.com/maps?q='+encodeURIComponent(x.lat)+','+encodeURIComponent(x.lng)+'" target="_blank" rel="noopener">View on map</a></td></tr>'}).join('')||'<tr><td colspan="6" class="mut">No records yet. They appear while a bus has a live GPS source (tracker or driver phone).</td></tr>'}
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
  cmsg("");
  document.getElementById("cdRes").checked=true;
  if(d.showModal)d.showModal();
}
function cmsg(t,bad){var m=document.getElementById("cdMsg");if(!m)return;m.textContent=t||"";m.className=bad?"bad":"ok";m.hidden=!t;if(t&&m.scrollIntoView)m.scrollIntoView({block:"nearest"})}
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
  if(!t){cmsg("Write a reply first.",true);SR.toast("Write a reply first.",true);return}
  if(!CUR)return;
  var res=document.getElementById("cdRes").checked;
  if(!SRF.live){SR.toast("Demo mode: the reply was not sent.",true);return}
  btn.disabled=true;
  SRF.reply(CUR.id,{text:t,resolve:res}).then(function(r){
    var s=(r&&r.sent)||{},parts=[];
    if(s.sms)parts.push("text");if(s.email)parts.push("email");
    SR.toast(parts.length?"Reply sent to the student by "+parts.join(" and ")+".":"Reply saved. No text or email was sent. Check the SMS and email settings.");
    if(res){SRF.remove("complaints",CUR,CURI);if(!SRF.live)CM.splice(CURI,1);renderComplaints()}
    closeCmp();
  }).catch(function(e){var m=e&&e.offline?"Could not reach the server. Check that it is running, then try again.":e&&e.status===401?"Your sign-in has expired. Log in again.":"Could not send the reply. Please try again.";cmsg(m,true);SR.toast(m,true)}).finally(function(){btn.disabled=false});
}
function renderComplaints(){var c=CM;
  document.getElementById('cmp').innerHTML=c.map(function(x,i){return '<li><span class="ic cmp">✉</span><div><b>'+esc(x.bus)+' · '+esc(x.who)+'</b><span>'+esc(x.text)+'</span></div><div style="text-align:right"><time>'+SR.ago(x.at)+'</time><br><button class="btn ghost sm" data-a="op" data-i="'+i+'" style="margin-top:8px;margin-right:6px">View</button><button class="btn ghost sm" data-a="rc" data-i="'+i+'" style="margin-top:8px">Resolve</button></div></li>'}).join('')||'<li style="display:block;padding:0;border:0;background:none">'+SR.empty('mail','No complaints','Complaints sent by students will appear here.')+'</li>';kpis()}
function kpis(){var s=stu();SR.tween(document.getElementById('k1'),bus().filter(function(b){return b.live}).length,0);
  SR.tween(document.getElementById('k2'),s.filter(function(x){return x.status==='Approved'}).length,0);document.getElementById('k2s').textContent=s.filter(function(x){return x.status==='Pending'}).length+' awaiting approval';
  if(!window.SROPS)SR.tween(document.getElementById('k3'),alerts().length,0);SR.tween(document.getElementById('k4'),CM.length,0)}
/* sign up requests */
function reqs(){var a=LV?RQ.map(function(u){return Object.assign({},u,{key:u.id,st:u.status||'pending'})}):S.get('sr_requests',[]).map(function(u){return Object.assign({},u,{key:u.id,st:u.status||'pending'})});
  return a.sort(function(x,y){return (y.createdAt||0)-(x.createdAt||0)})}
var RL={student:'Student',driver:'Transport faculty / driver',admin:'Admin'};
function row(k,v){return v?'<div><dt>'+k+'</dt><dd>'+esc(v)+'</dd></div>':''}
function renderRequests(){var all=reqs(),f=document.getElementById('rqf').value,n=all.filter(function(r){return r.st==='pending'}).length;
  var b=document.getElementById('nrq');b.textContent=n;b.hidden=!n;
  var l=all.filter(function(r){return f==='all'||r.st===f});
  document.getElementById('rql').innerHTML=l.map(function(r){var role=r.role==='student'?[['Department',r.dept],['Roll number',r.roll],['Bus chosen',r.busNumber],['Stop chosen',r.stopName?r.stopOrder+'. '+r.stopName:'']]:[['ID',r.sid],['Trade',r.trade],['Scale',r.scale]];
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
  if(!ok){var d0={status:'declined',reviewedAt:Date.now()};
    if(LV)return SRF.decline(r.id).then(function(){SR.toast('Request declined.')}).catch(function(){SR.toast('Could not save. Please try again.',true)});
    var a0=S.get('sr_requests',[]);a0.forEach(function(x){if(String(x.id)===String(key))Object.assign(x,d0)});S.set('sr_requests',a0);renderRequests();return SR.toast('Request declined.')}
  if(LV){SR.toast('Creating the login...');
    return SRF.issue(r).then(function(c){SR.toast('Request approved.');dlg(r,c)}).catch(function(e){SR.toast(e&&e.error==='roll_used'?'This roll number is already used by another student. Decline this request.':e&&e.error==='cnic_taken'?'This CNIC already has an account. Decline this request.':e&&e.error==='email_taken'?'This email is already used by another account. Decline this request.':e&&e.status===401||e&&e.status===403?'You do not have permission. Sign in as an approved admin.':'Could not create the login. Please try again.',true)})}
  /* demo: the account is kept in this browser only */
  var ac=S.get('sr_accounts',[]),un;do{un=SRF.makeUser(r.name)}while(ac.some(function(x){return x.username===un}));
  var pw=SRF.makePw();ac.push({username:un,pw:pw,role:r.role,name:r.name});S.set('sr_accounts',ac);
  var a=S.get('sr_requests',[]);a.forEach(function(x){if(String(x.id)===String(key))Object.assign(x,{status:"approved",username:un,reviewedAt:Date.now()})});S.set('sr_requests',a);
  renderRequests();SR.toast('Request approved.');dlg(r,{username:un,password:pw})}
document.getElementById('rqf').addEventListener('change',renderRequests);
/* tabs */
document.getElementById('tabs').addEventListener('click',function(e){var b=e.target.closest('.tab');if(!b)return;
  document.querySelectorAll('.tab').forEach(function(t){t.setAttribute('aria-selected',t===b)});
  ['ov','rq','st','bu','gd','tr','al','bl','cm'].forEach(function(k){document.getElementById('p-'+k).hidden=k!==b.dataset.t});if(window.SROPS)SROPS.onTab(b.dataset.t);if(b.dataset.t==='cm')renderComplaints();if(b.dataset.t==='bl')renderBusLog();if(b.dataset.t==='rq')renderRequests()});
/* actions */
document.addEventListener('change',function(e){var t=e.target;if(!LV||!t.dataset||!t.dataset.f)return;var d={};
  if(t.dataset.f==='busId'){d.busId=t.value;d.stop=null}else d.stop=t.value===''?null:+t.value;
  SRF.updateUser(t.dataset.u,d).then(function(){SR.toast('Saved.')}).catch(function(){SR.toast('Could not save. Please try again.',true)})});
document.addEventListener('click',function(e){var b=e.target.closest('[data-a]');if(!b)return;var i=+b.dataset.i,a=b.dataset.a;
  if(a==='ra'||a==='rd'){decide(b.dataset.k,a==='ra');return}
  if(LV&&(a==='ds'||a==='da'||a==='dd')){var u=a==='ds'?stu()[i]:drivers()[i],ok=(a==='da');
    SRF.updateUser(u.uid,{approved:ok,status:ok?'approved':'suspended'}).then(function(){SR.toast(ok?'Account approved.':'Account suspended.')}).catch(function(){SR.toast('Could not save. Please try again.',true)});return}
  if(a==='ap'){var s=stu();s[i].status='Approved';S.set('sr_students',s);renderStudents();SR.toast('Student approved.')}
  if(a==='ds'){var s2=stu();var n=s2.splice(i,1)[0];S.set('sr_students',s2);renderStudents();SR.toast(n.name+' has been removed.')}
  if(a==='db'){var bb=bus();var r=bb.splice(i,1)[0];S.set('sr_buses',bb);renderBuses();SR.toast(r.name+' has been removed.')}
  if(a==='op'){openComplaint(i)}
  if(a==='rc'){SRF.remove('complaints',CM[i],i);if(!SRF.live)CM.splice(i,1);renderComplaints();SR.toast('Complaint marked as resolved.')}});
if(LV){document.getElementById('sf').hidden=true;document.getElementById('stH').textContent='Student accounts';document.getElementById('bfH').textContent='Buses';
  ['bd','bp'].forEach(function(k){document.getElementById(k).parentNode.hidden=true});document.querySelector('label[for="bn"]').textContent='Bus number';document.querySelector('label[for="br"]').textContent='Route code';
  document.getElementById('bn').placeholder='GBA895';document.getElementById('br').placeholder='R-30';document.getElementById('drvPanel').hidden=false;document.getElementById('mapNote').textContent='Live positions from the drivers\' phones.';document.getElementById('clrA').hidden=false}
document.getElementById('sf').addEventListener('submit',function(e){e.preventDefault();var n=document.getElementById('sn'),id=document.getElementById('si');
  if(!n.value.trim()||!id.value.trim()){SR.toast('Please enter the student name and ID.',true);return}
  var s=stu();s.unshift({id:id.value.trim(),name:n.value.trim(),dept:document.getElementById('sd').value.trim()||'-',phone:document.getElementById('sp').value.trim()||'-',bus:document.getElementById('sb').value,status:'Approved'});S.set('sr_students',s);this.reset();renderStudents();SR.toast('Student added.')});
document.getElementById('bf').addEventListener('submit',function(e){e.preventDefault();var n=document.getElementById('bn');
  if(!n.value.trim()){SR.toast('Please enter a bus name.',true);return}
  if(LV){var rc=document.getElementById('br').value.trim().toUpperCase(),form=this;if(!/^[A-Z0-9-]{2,10}$/.test(rc)){SR.toast('Enter a route code of 2-10 letters, digits or "-", for example R-30.',true);return}
    SRF.addBus({busNumber:n.value.trim(),routeCode:rc}).then(function(){form.reset();SR.toast('Bus added. Assign its driver, students and GPS device.');return SRF.buses().then(function(l){SR.registerBuses(l);rebuildMap();renderBuses();renderStudents()})},
      function(er){SR.toast(er&&er.error==='bus_exists'?'A bus with that number already exists.':er&&er.error==='route_in_use'?'That route code already belongs to another bus.':'Could not add the bus. Please try again.',true)});return}
  var b=bus();b.push({name:n.value.trim(),route:document.getElementById('br').value.trim()||'-',driver:document.getElementById('bd').value.trim()||'-',phone:document.getElementById('bp').value.trim()||'-',live:0});S.set('sr_buses',b);this.reset();renderBuses();SR.toast('Bus added.')});
document.getElementById('clrA').addEventListener('click',function(){if(!confirm('Remove password-reset requests older than 7 days and resolved alerts past the retention period? Open alerts and all SOS emergencies are kept.'))return;
  SRF.clear('alerts').then(function(r){SR.toast('Removed '+(r&&r.removed||0)+' old record(s). Open alerts and emergencies are kept.')},function(){SR.toast('Could not tidy the history.',true)})});
/* live */
SR.watch();if(LV){SRF.listUsers(function(a){US=a;renderStudents();renderBuses()});SRF.listRequests(function(a){RQ=a;renderRequests()})}
var map=null;function rebuildMap(){var ix=SR.ROUTES.map(function(r,i){return i});map=new SR.LiveMap(document.getElementById('map'),ix,{});map.run();
  document.getElementById('mapLegend').innerHTML=SR.ROUTES.map(function(r){return '<span><i style="background:'+r.color+'"></i>'+esc(r.bus)+'</span>'}).join('')+'<span class="sample" id="mapNote">Positions come only from received GPS fixes (tracker first, driver phone as backup).</span>'}
rebuildMap();var firstK=1;
window.SRADMIN={onFleet:function(){renderBuses()},user:function(uid){var u=stu().filter(function(x){return String(x.uid)===String(uid)})[0];return u||null}};if(window.SRGPS&&LV)SRGPS.start();if(window.SROPS&&LV)SROPS.start();
var cnt=0;
SR.tick(function(){var t=Date.now(),h='',anyOver=false,offN=0;
  /* live mode: the fleet table and status chip come from the server's dual-source view (admin-ops.js) */
  if(LV&&window.SROPS){var FL=window.SRGPS?SRGPS.fleet().list:[],ov=FL.some(function(b){return b.freshness==='live'&&b.speed>SR.LIMIT}),off=FL.filter(function(b){return b.freshness!=='live'}).length;
    SR.status(document.getElementById('schip'),ov||off>0,'All buses live',ov?'A bus is above the speed limit':(FL.length-off)+' of '+FL.length+' buses live');
    if(cnt<=0||cnt%10===0)renderAlerts();cnt=cnt<0?1:cnt+1;return}
  SR.ROUTES.forEach(function(r,i){var s=SR.state(i,t),off=LV&&s.offline,over=!off&&s.speed>SR.LIMIT+1;
    if(!LV&&over&&(!lastSpd[i]||t-lastSpd[i]>60000)){lastSpd[i]=t;spd.unshift({type:'spd',bus:r.bus,speed:Math.round(s.speed),at:t});cnt=-1}
    var done=s.p>=SR.FR[4];if(over)anyOver=true;if(off)offN++;
    var srcTxt=!LV?'-':s.status==='none'?'<span class="gsrc none">No location</span>':'<span class="gsrc '+(s.status==='live'?(s.source==='phone'?'phone':''):'last')+'">'+esc(SR.srcName(s.source))+'</span>'+(s.status==='live'?'':'<span class="mut">last known '+esc(SR.ago(s.seen))+'</span>');
    h+='<tr><td><b>'+esc(r.bus)+'</b><span class="mut">Route '+esc(r.id)+'</span></td><td>'+(LV?esc((bus()[i]||{}).driver||'-'):r.driver)+'</td><td>'+(off?'-':Math.round(s.speed)+' km/h')+'</td><td>'+srcTxt+'</td><td>'+(off?'-':esc(s.next))+'</td><td><span class="pill '+(off?'nosig':over?'crit':(done?'mut':'ok'))+'">'+(off?(s.status==='none'?'No location':'Not live'):over?'Over-speed':(done?'At college':'On route'))+'</span></td></tr>'});
  document.getElementById('fleet').innerHTML=h;var warnT=anyOver?'A bus is above the speed limit':(offN?((SR.ROUTES.length-offN)+' of '+SR.ROUTES.length+' buses live'):'');SR.status(document.getElementById('schip'),anyOver||offN>0,'All buses running normally',warnT);
  if(cnt<=0||cnt%10===0)renderAlerts();cnt=cnt<0?1:cnt+1},1000);
bsel();renderStudents();renderBuses();renderAlerts();renderRequests();var lastRq='';setInterval(function(){if(LV)return;var j=localStorage.getItem('sr_requests')||'';if(j!==lastRq){lastRq=j;renderRequests()}},2000);
SRF.list('alerts',function(a){AL=a;renderAlerts()});SRF.list('busLog',function(a){BL=a;renderBusLog()});document.getElementById('blf').addEventListener('change',renderBusLog);document.getElementById('clrB').addEventListener('click',function(){SRF.clear('busLog',BL).then(function(){BL=[];renderBusLog();SR.toast('Records cleared.')}).catch(function(){SR.toast('Could not clear. Please try again.',true)})});SRF.list('complaints',function(a){CM=a;renderComplaints();kpis()});
});