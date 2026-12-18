(function(){var st=document.createElement('style');st.id='settings-style';st.textContent='.srow{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:16px 4px;border-bottom:1px solid var(--hair)}\n.srow:last-of-type{border-bottom:0}\n.srow label{font:500 14.5px var(--f);color:var(--txt);letter-spacing:-.005em}\n.srow input[type=password],.srow input[type=text]{width:280px;max-width:100%;padding:11px 14px;border-radius:12px;border:1px solid var(--bd);background:var(--fld);color:var(--txt);font:500 14px var(--f);outline:none;transition:border-color .2s,box-shadow .2s}\n.srow input[type=password]:focus,.srow input[type=text]:focus{border-color:#dcb868;box-shadow:0 0 0 3px rgba(220,184,104,.22)}\n.srow input[type=range]{width:240px;accent-color:#dcb868}\n.srow b{color:var(--accent);font-weight:700}\n.panel .btn#saveS,.panel .btn#pwS{margin-top:20px;padding:14px 30px;border-radius:14px;font:700 15px var(--f);letter-spacing:.01em;background:linear-gradient(135deg,#f5e3a6 0%,#dcb868 55%,#b8892b 100%);color:#081a3d;border:0;cursor:pointer;box-shadow:0 10px 24px -10px rgba(184,137,43,.75),inset 0 1px 0 rgba(255,255,255,.45);transition:transform .18s ease,box-shadow .18s ease,filter .18s ease}.panel .btn#saveS:hover,.panel .btn#pwS:hover{transform:translateY(-2px);filter:brightness(1.05);box-shadow:0 14px 30px -10px rgba(184,137,43,.9),inset 0 1px 0 rgba(255,255,255,.5)}.panel .btn#saveS:active,.panel .btn#pwS:active{transform:translateY(0) scale(.98)}.panel .btn#saveS:focus-visible,.panel .btn#pwS:focus-visible{outline:2px solid #f0d98f;outline-offset:3px}\n.sample{line-height:1.6}#stb td{white-space:normal;vertical-align:middle}#stb td:nth-child(3){min-width:230px}#stb td:nth-child(3) select{display:block;width:100%;max-width:260px;margin:4px 0}.who{position:relative}.avt{width:42px;height:42px;border-radius:50%;border:2px solid #dcb868;background:linear-gradient(135deg,#1b3a7a,#081a3d);color:#f0d98f;font:700 16px var(--f);display:grid;place-items:center;cursor:pointer;padding:0;overflow:hidden;margin-right:10px;flex:0 0 auto}.avt img{width:100%;height:100%;object-fit:cover}.pcard{position:absolute;right:0;top:calc(100% + 12px);width:280px;background:var(--panel);border:1px solid var(--bd);border-radius:18px;padding:18px;box-shadow:0 24px 50px -20px rgba(0,0,0,.45);z-index:60;text-align:left}.pcard[hidden]{display:none}.pcard h3{margin:0 0 2px;font:800 17px var(--f);color:var(--txt)}.pcard .rl{font:600 12px var(--f);color:var(--accent);margin-bottom:10px}.pcard .pr{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid var(--hair);font-size:13px}.pcard .pr span{color:var(--mist)}.pcard .pr b{color:var(--txt);text-align:right;word-break:break-word}.pcard button{width:100%;margin-top:12px}.stabs{display:none;gap:10px;flex-wrap:wrap;margin:0 0 22px}.on-settings .stabs{display:flex}.stabs button{font:600 14px var(--f);padding:11px 20px;border-radius:999px;border:1px solid var(--bd);background:var(--panel);color:var(--txt);cursor:pointer;transition:all .2s ease}.stabs button:hover{border-color:#dcb868;transform:translateY(-1px)}.stabs button.on{background:linear-gradient(135deg,#f5e3a6 0%,#dcb868 55%,#b8892b 100%);color:#081a3d;border-color:transparent;box-shadow:0 8px 20px -10px rgba(184,137,43,.75)}.top .who .chip{display:none!important}.gbox{position:absolute;left:28px;top:50%;margin-top:-36px;width:72px;height:72px;border-radius:20px;display:grid;place-items:center;background:linear-gradient(135deg,rgba(220,184,104,.28),rgba(184,137,43,.08));border:1px solid rgba(220,184,104,.6)}.gbox svg{width:34px;height:34px;fill:none;stroke:#dcb868;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.sbus{position:absolute;right:26px;bottom:-4px;width:230px;height:auto;opacity:.22;pointer-events:none}@media (max-width:700px){.on-settings .head{padding-left:28px;padding-top:96px}.gbox{left:24px;top:24px;margin-top:0}.sbus{display:none}}@media (prefers-reduced-motion:no-preference){@keyframes sr-lift{from{opacity:0;transform:translateY(16px) scale(.985)}to{opacity:1;transform:none}}@keyframes sr-route-in{from{stroke-dashoffset:600}to{stroke-dashoffset:0}}.head{animation:sr-lift .7s cubic-bezier(.2,.7,.2,1) both}.kpi{animation:sr-lift .7s cubic-bezier(.2,.7,.2,1) both}.kpi:nth-child(2){animation-delay:.08s}.kpi:nth-child(3){animation-delay:.16s}.kpi:nth-child(4){animation-delay:.24s}.panel{animation:sr-lift .7s .2s cubic-bezier(.2,.7,.2,1) both}.panel:hover{transform:translateY(-2px);transition:transform .3s ease,box-shadow .3s ease}.btn:hover{transform:translateY(-1px)}path[stroke-dasharray]{animation:sr-route-in 2.4s ease-out both}}:root:not([data-theme=light]) .srow input[type=password],:root:not([data-theme=light]) .srow input[type=text]{background:rgba(4,12,32,.7);border:1px solid rgba(220,184,104,.28);color:#f8fafc;caret-color:#f0d98f}:root:not([data-theme=light]) .srow input[type=password]::placeholder{color:#7d8aa5}:root:not([data-theme=light]) .srow input[type=password]:focus,:root:not([data-theme=light]) .srow input[type=text]:focus{border-color:#dcb868;box-shadow:0 0 0 3px rgba(220,184,104,.22)}:root:not([data-theme=light]) .srow label{color:#f1f5fb}:root:not([data-theme=light]) input.sw{background:rgba(148,163,200,.28);border-color:rgba(148,163,200,.35)}:root:not([data-theme=light]) input.sw:checked{background:#ffffff;border-color:rgba(255,255,255,.6)}input.sw{width:46px;height:26px;border-radius:99px;border:1px solid #c5cfe0;background:#e6ebf4;box-shadow:inset 0 1px 2px rgba(8,26,61,.1);transition:background .2s ease,border-color .2s ease}input.sw::after{top:2px;left:2px;width:20px;height:20px;border-radius:50%;background:linear-gradient(135deg,#f5e3a6 0%,#dcb868 55%,#b8892b 100%);box-shadow:0 2px 5px rgba(184,137,43,.45);transition:transform .2s ease}input.sw:checked{background:#ffffff;border-color:#c5cfe0;box-shadow:inset 0 1px 2px rgba(8,26,61,.06)}input.sw:checked::after{transform:translateX(20px)}input.sw:focus-visible{outline:2px solid #dcb868;outline-offset:3px}';document.head.appendChild(st)})();
/* Role navigation from the SafeRide Page Pack: student top bar, admin sidebar, driver has no menu. Views switch with #hash. */
(function(){
  var B=document.body,role=B.getAttribute('data-role');if(!role)return;
  var $=function(s,r){return(r||document).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
  var P={map:'<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    bus:'<path d="M8 6v6M16 6v6M2 12h19.6M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2s-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>',
    bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    msg:'<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    user:'<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    grid:'<rect x="3" y="3" width="7" height="9"/><rect x="14" y="3" width="7" height="5"/><rect x="14" y="12" width="7" height="9"/><rect x="3" y="16" width="7" height="5"/>',
    check:'<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/>',
    sliders:'<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
    menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
    sat:'<path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><circle cx="12" cy="20" r="1"/>'};
  var ic=function(n){return '<svg class="ni" viewBox="0 0 24 24" aria-hidden="true">'+P[n]+'</svg>'};
  var esc=function(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})};
  var HOME={student:'student.html',admin:'admin.html',driver:'driver.html'};
  var NAV={student:[['map','Live map','map'],['my-bus','My bus','bus'],['alerts','Alerts','bell'],['complaints','Complaint','msg'],['profile','Profile','user']],
    admin:[['overview','Overview','grid'],['fleet','Fleet map','map'],['alerts','Emergencies & alerts','bell'],['trips','Trips','bus'],['approvals','Requests','check'],['students','Students','user'],['buses','Buses and crew','bus'],['devices','GPS devices','sat'],['complaints','Complaints','msg'],['settings','Settings','sliders']]};
  var items=NAV[role],brand=$('.top .brand');
  if(brand)brand.setAttribute('href',HOME[role]);   /* the logo always returns to the user's home */
  if(!items)return;                                   /* driver: no menu, only Log out */
  B.classList.add('has-nav',role==='admin'?'has-side':'has-bar');
  var U={};try{U=JSON.parse(sessionStorage.getItem('sr_user')||'{}')}catch(e){}
  var tag=function(el,v){if(el)el.setAttribute('data-v',v)};
  function panel(v,html){var s=document.createElement('section');s.className='panel';s.setAttribute('data-v',v);s.innerHTML=html;return s}
  if(role==='student'){
    tag($('.o1'),'map');tag($('.eta'),'map');tag($('.sos'),'map');tag($('.o3'),'my-bus');tag($('.o5'),'complaints');tag($('#asgPanel'),'map my-bus');
    var host=$('.grid aside')||$('.grid'),nm=U.user||'Student';
    host.appendChild(panel('my-bus','<h2>Driver and conductor</h2><p id="drvT" class="sample">Choose your bus on the Live map page.</p><button class="btn ghost sm" type="button" id="toMap">View on map</button>'));
    host.appendChild(panel('alerts','<h2>Your alerts</h2><div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 14px">'+[['all','All'],['sos','SOS'],['spd','Speed'],['gps','GPS']].map(function(c,i){return '<button type="button" class="fc'+(i?'':' on')+'" data-f="'+c[0]+'" aria-pressed="'+(i?'false':'true')+'">'+c[1]+'</button>'}).join('')+'</div><ul class="feed" id="myAl"><li style="display:block;padding:0;border:0;background:none"><p class="sample">Loading alerts for your bus...</p></li></ul>'));
    var AF='all',MYAL=[],ALN={sos:'SOS alert',spd:'Over-speed',call:'Call request',gps_lost:'GPS lost',device_offline:'Tracker offline',stoppage:'Unexpected stop'};
    var paintAl=function(){var l=MYAL.filter(function(a){return AF==='all'||(AF==='gps'?/gps_lost|device_offline|stoppage/.test(a.type):a.type===AF)});
      $('#myAl').innerHTML=l.map(function(a){return '<li><span class="ic '+(a.type==='sos'?'sos':'spd')+'">'+(a.type==='sos'?'!':'▲')+'</span><div><b>'+esc(ALN[a.type]||a.type)+'</b><span>'+esc(a.bus||'')+(a.type==='spd'&&a.speed!=null?' at '+Math.round(a.speed)+' km/h':'')+(a.detail?' · '+esc(a.detail):'')+'</span></div><time>'+esc(window.SR?SR.ago(a.at):'')+'</time></li>'}).join('')||'<li style="display:block;padding:0;border:0;background:none"><p class="sample">All quiet. No alerts for your bus.</p></li>'};
    var loadAl=function(){if(window.SRF&&SRF.myAlerts)SRF.myAlerts().then(function(a){MYAL=a||[];paintAl()},function(){})};setTimeout(loadAl,1200);setInterval(loadAl,20000);
    var profHtml=function(){var demo=!(window.SRF&&SRF.live),pf=demo?[['Full name',nm],["Father's name",'Sample Father'],['Email','student@example.com'],['Registered mobile','+92 3XX XXXXXXX'],['Department','CIT'],['Roll number','CIT023']]:[['Full name',nm],["Father's name",U.father],['Email',U.email],['Registered mobile',U.phone],['Department',U.dept],['Roll number',U.roll]];return (U.photo&&/^data:image\/(jpeg|png);base64,/.test(U.photo)?'<div class="av has"><img src="'+U.photo+'" alt="Your photo"></div>':'<div class="av">'+esc(nm.charAt(0).toUpperCase())+'</div>')+'<h2>'+esc(nm)+'</h2><p><span class="pill ok">Approved</span></p>'+pf.map(function(r){return '<div class="kv"><span>'+r[0]+'</span><b>'+esc(r[1]||'Not provided')+'</b></div>'}).join('')+'<p style="margin-top:16px"><button class="btn ghost" type="button" id="pOut">Log out</button></p>';};
    var profPanel=panel('profile',profHtml());host.appendChild(profPanel);
    /* the server's answer about the person arrives after this page is built: repaint the profile when it does */
    window.addEventListener('sr-user',function(){try{U=JSON.parse(sessionStorage.getItem('sr_user')||'{}')}catch(e){}nm=U.user||'Student';profPanel.innerHTML=profHtml();var po=profPanel.querySelector('#pOut');if(po)po.onclick=function(){$('#out').click()}});
    /* parents follow only their own bus (set by the transport office), so there is no bus / route chooser here */
    $('#toMap').onclick=function(){location.hash='map'};$('#pOut').onclick=function(){$('#out').click()};
    $$('.fc').forEach(function(b){b.onclick=function(){$$('.fc').forEach(function(x){x.classList.toggle('on',x===b);x.setAttribute('aria-pressed',x===b?'true':'false')});AF=b.getAttribute('data-f');paintAl()}});
    setInterval(function(){var s=$('#routeSel'),r=window.SR&&SR.ROUTES&&s&&SR.ROUTES[+s.value];if(r)$('#drvT').innerHTML='<b>'+esc(r.bus)+' · Route '+esc(r.id)+'</b><br>Driver: '+esc(r.driver)+(r.phone?'<br>Phone: '+esc(r.phone):'')},1500);
  }else{
    var mp=$('#map').closest('.panel'),fp=$('#feed1').closest('.panel');
    tag($('.kpis'),'overview');tag($('#p-ov'),'overview fleet');tag(fp,'overview');
    $$('#p-ov .panel').forEach(function(p){if(p!==fp)tag(p,'overview fleet')});
    tag(mp,'fleet');
    tag($('#p-rq'),'approvals');tag($('#p-st'),'students');tag($('#p-bu'),'buses');tag($('#p-gd'),'devices');tag($('#p-al'),'alerts');tag($('#p-tr'),'trips');tag($('#p-cm'),'complaints');
    var sv={};try{sv=JSON.parse(localStorage.getItem('sr_rules')||'{}')}catch(e){}
    var set=panel('settings','<h2>Alert rules</h2><p class="sample">Preview: these values are saved in this browser and are not yet connected to the live alert engine.</p><div class="srow"><label for="spd">Speed limit</label><span><input id="spd" type="range" min="10" max="120" value="'+(sv.spd||45)+'"> <b id="spv">'+(sv.spd||45)+'</b> km/h</span></div>'+[['r1','Over-speed alert'],['r2','Delay alert (after 5 min)'],['r3','Route deviation'],['r4','Long stop (after 8 min)']].map(function(r){return '<div class="srow"><label for="'+r[0]+'">'+r[1]+'</label><input class="sw" id="'+r[0]+'" type="checkbox"'+(sv[r[0]]===false?'':' checked')+'></div>'}).join('')+'<p style="margin-top:16px"><button class="btn" type="button" id="saveS">Save settings</button></p>');
    $('main .wrap').appendChild(set);
    var acc=panel('settings','<h2>Account</h2><p class="sample">Change your admin password. You stay signed in.</p><div class="srow"><label for="pwc">Current password</label><span><input id="pwc" type="password" autocomplete="current-password"></span></div><div class="srow"><label for="pwn">New password</label><span><input id="pwn" type="password" autocomplete="new-password"></span></div><div class="srow"><label for="pwr">Repeat new password</label><span><input id="pwr" type="password" autocomplete="new-password"></span></div><button class="btn" id="pwS" type="button">Change password</button>');
    $('main .wrap').appendChild(acc);
    $('#pwS').onclick=function(){var c=$('#pwc').value,n=$('#pwn').value,r=$('#pwr').value;
      if(!c||!n)return SR.toast('Fill in all three fields.',true);
      if(n.length<8)return SR.toast('New password must be at least 8 characters.',true);
      if(n!==r)return SR.toast('New passwords do not match.',true);
      window.SRF.changePassword(c,n).then(function(){['pwc','pwn','pwr'].forEach(function(i){$('#'+i).value=''});SR.toast('Password changed.')}).catch(function(e){SR.toast(e&&e.error==='wrong'?'Current password is wrong.':e&&e.error==='weak'?'New password must be at least 8 characters.':'Could not change password.',true)})};
    $('#spd').oninput=function(){$('#spv').textContent=this.value};
    $('#saveS').onclick=function(){var o={spd:+$('#spd').value};['r1','r2','r3','r4'].forEach(function(k){o[k]=$('#'+k).checked});try{localStorage.setItem('sr_rules',JSON.stringify(o))}catch(e){}if(window.SR&&SR.toast)SR.toast('Settings saved.')};
    $$('main section[id^="p-"]').forEach(function(s){s.removeAttribute('hidden');new MutationObserver(function(){if(s.hasAttribute('hidden'))s.removeAttribute('hidden')}).observe(s,{attributes:true,attributeFilter:['hidden']})});
  }
  var nav=document.createElement(role==='admin'?'aside':'nav');
  nav.id='nav';nav.className=role==='admin'?'side':'snav';nav.setAttribute('aria-label',role==='admin'?'Admin menu':'Student menu');
  nav.innerHTML=(role==='admin'?'<a class="sbrand" href="admin.html"><img src="assets/logo.png" alt="SafeRide logo"><strong>Safe<span>Ride</span></strong></a>':'')+items.map(function(i){return '<a href="#'+i[0]+'" data-n="'+i[0]+'">'+ic(i[2])+'<span class="lb">'+i[1]+'</span><b class="bd" hidden></b></a>'}).join('');
  if(role==='admin'){
    B.appendChild(nav);var sc=document.createElement('div');sc.className='scrim';B.appendChild(sc);
    var mb=document.createElement('button');mb.type='button';mb.className='menu-btn';mb.setAttribute('aria-label','Open menu');mb.innerHTML=ic('menu');$('.top .wrap').insertBefore(mb,$('.top .wrap').firstChild);
    mb.onclick=function(){B.classList.toggle('nav-open')};sc.onclick=function(){B.classList.remove('nav-open')};
  }else{var who=$('.top .who');who.parentNode.insertBefore(nav,who)}
  nav.addEventListener('click',function(e){var a=e.target.closest('a[data-n]');if(!a)return;e.preventDefault();e.stopPropagation();if(location.hash==='#'+a.getAttribute('data-n'))route();else location.hash=a.getAttribute('data-n')});

  function findPanel(title){return $$('main .panel').filter(function(p){var h=p.querySelector('h2');return h&&h.textContent.trim()===title})[0]}
  function goSection(k){
    var t=k==='bl'?$('#p-bl .panel'):findPanel(k==='alerts'?'Alert rules':'Account');
    if(t)t.scrollIntoView({behavior:'smooth',block:'start'});
    $$('#stabs button').forEach(function(b){b.classList.toggle('on',b.getAttribute('data-go')===k)});
  }
  function setSettings(on){
    B.classList.toggle('on-settings',on);
    var head=$('.head');if(!head||!on||$('#stabs'))return;
    var t=document.createElement('div');t.id='stabs';t.className='stabs';
    t.innerHTML='<button type="button" data-go="bl">Bus records</button><button type="button" data-go="alerts">Alert rules</button><button type="button" data-go="account">Account</button>';
    head.parentNode.insertBefore(t,head.nextSibling);
    $$('#stabs button').forEach(function(b){b.onclick=function(){goSection(b.getAttribute('data-go'))}});
  }
  function route(){
    var h=location.hash.slice(1),it=items.filter(function(i){return i[0]===h})[0]||items[0];
    $$('[data-v]').forEach(function(el){el.classList.toggle('vh',el.getAttribute('data-v').split(' ').indexOf(it[0])<0)});
    $$('#nav a[data-n]').forEach(function(a){if(a.getAttribute('data-n')===it[0])a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
    var g=$('.grid');if(g)g.classList.toggle('solo',it[0]!=='map');
    setSettings(it[0]==='settings');
    var h1=$('.head h1');if(role==='admin'&&h1)h1.textContent=it[1];
    document.title='SafeRide · '+it[1];B.classList.remove('nav-open');window.scrollTo(0,0);setTimeout(function(){if(window.SRMAPS)SRMAPS.refresh()},80)}
  function badge(n,c,k){var b=$('#nav a[data-n="'+n+'"] .bd');if(!b)return;b.className='bd'+(k?' '+k:'');b.textContent=c>0?c:'';b.hidden=!(c>0)}
  if(role==='admin')setInterval(function(){var v=function(i){return parseInt(($(i)||{}).textContent,10)||0};badge('alerts',v('#k3'));badge('complaints',v('#k4'),'gold');badge('approvals',v('#nrq'),'gold');badge('trips',v('#ntr'),'gold');badge('students',v('#nas'),'gold')},2000);
  window.addEventListener('hashchange',route);route();setTimeout(route,600);
  window.SRNAV={badge:badge};
})();