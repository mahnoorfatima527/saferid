/* SafeRide shared dashboard code: storage, sample routes, live map simulation, SOS, motion helpers. All data here is sample data for demonstration. */
(function(w){
  var mem={};
  var S={
    get:function(k,d){try{var v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return k in mem?mem[k]:d}},
    set:function(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){mem[k]=v}}
  };
  var calm=window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches;
  function user(def){try{var u=JSON.parse(sessionStorage.getItem('sr_user')||'null');if(u)return u}catch(e){}return def}
  function signOut(){try{sessionStorage.removeItem('sr_user')}catch(e){}return (w.SRF&&SRF.live)?SRF.auth.signOut():Promise.resolve()}
  var tt;
  function toast(msg,bad){
    var t=document.getElementById('toast');if(!t){t=document.createElement('div');t.id='toast';t.className='toast';t.setAttribute('role','status');document.body.appendChild(t)}
    t.textContent=msg;t.className='toast on'+(bad?' bad':'');clearTimeout(tt);tt=setTimeout(function(){t.className='toast'},3400)}
  function ago(ts){var s=Math.max(1,Math.round((Date.now()-ts)/1000));if(s<60)return s+' s ago';var m=Math.round(s/60);if(m<60)return m+' min ago';return Math.round(m/60)+' h ago'}
  function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}

  /* number that eases to its new value */
  function tween(el,to,dec,suffix){
    dec=dec||0;suffix=suffix||'';var from=el._v;el._v=to;
    var fmt=function(v){return v.toFixed(dec)+suffix};
    if(calm||from===undefined||Math.abs(from-to)<1e-9){el.textContent=fmt(to);return}
    var t0=performance.now(),d=600;cancelAnimationFrame(el._r);
    (function step(n){var k=Math.min(1,(n-t0)/d),e=1-Math.pow(1-k,3);el.textContent=fmt(from+(to-from)*e);if(k<1)el._r=requestAnimationFrame(step)})(t0)}
  function countUp(el,to){el._v=undefined;if(calm){el.textContent=to;return}el._v=0;el.textContent='0';tween(el,to,0)}

  /* ---------- sample routes ---------- */
  var FR=[.06,.3,.52,.74,.96];
  var ROUTES=[
    {id:'R-12',bus:'Bus 12',driver:'Imran Shah',km:14.2,off:0,path:'M40 440C150 390 180 260 290 280S470 430 560 310 700 130 765 90',stops:['City Bus Stand','Model Town','Civil Lines','Canal Road','Main Gate'],color:'#dcb868'},
    {id:'R-07',bus:'Bus 07',driver:'Tariq Mehmood',km:11.6,off:55,path:'M35 120C150 80 240 230 370 200S560 70 670 190 760 380 770 450',stops:['Rail Bazaar','Garden Town','Medical Square','Bypass Road','Main Gate'],color:'#8fb8ff'},
    {id:'R-21',bus:'Bus 21',driver:'Rashid Ali',km:17.4,off:100,path:'M30 300C120 230 230 380 350 340S540 200 640 300 740 440 775 380',stops:['Old Market','Cantt Road','Lake View','University Chowk','Main Gate'],color:'#7be0b4'}
  ];
  var PERIOD=150,LIMIT=45,MINE=3,STALE=90000;
  /* real route coordinates (lat,lng) in driving order, one list per route. SAMPLE points around Gujrat: replace with your real routes. */
  var LL={
    'R-12':[[32.542,74.045],[32.549,74.056],[32.555,74.064],[32.560,74.071],[32.566,74.077],[32.571,74.085],[32.576,74.093],[32.581,74.101]],
    'R-07':[[32.605,74.050],[32.599,74.059],[32.593,74.069],[32.588,74.078],[32.585,74.088],[32.583,74.095],[32.5815,74.1005],[32.581,74.101]],
    'R-21':[[32.550,74.130],[32.556,74.122],[32.564,74.116],[32.570,74.112],[32.575,74.108],[32.579,74.105],[32.5805,74.1025],[32.581,74.101]]};
  /* project a GPS fix onto a route and return progress 0..1 along it */
  function project(id,lat,lng){var pts=LL[id];if(!pts)return 0;var cum=[0],i;
    for(i=1;i<pts.length;i++)cum.push(cum[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
    var best=1e9,at=0;
    for(i=1;i<pts.length;i++){var ax=pts[i-1][0],ay=pts[i-1][1],bx=pts[i][0]-ax,by=pts[i][1]-ay,l2=bx*bx+by*by||1e-12;
      var u=Math.max(0,Math.min(1,((lat-ax)*bx+(lng-ay)*by)/l2)),dx=lat-(ax+bx*u),dy=lng-(ay+by*u),d=dx*dx+dy*dy;
      if(d<best){best=d;at=cum[i-1]+Math.sqrt(l2)*u}}
    return Math.min(1,at/cum[cum.length-1])}
  /* live data from Firebase (buses/{routeId}); filled by SRF.watchBuses */
  var LIVE={},sm={};
  function liveOn(){return !!(w.SRF&&SRF.live)}
  function fix(i,t){var d=LIVE[ROUTES[i].id];return d&&d.lat!=null?d:null}
  function fresh(d,t){return !!d&&d.on!==false&&t-d.at<STALE}
  function speed(i,t){if(liveOn()){var d=fix(i,t);return fresh(d,t)?(d.speed||0):0}return 38+9*Math.sin(t/9000+i*2)+3*Math.sin(t/2300+i)}
  function rawProg(i,t){if(liveOn()){var d=fix(i,t);return d?project(ROUTES[i].id,d.lat,d.lng):0}return (((t/1000+ROUTES[i].off)/PERIOD)%1+1)%1}
  function prog(i,t){var p=rawProg(i,t);if(!liveOn())return p;
    var m=sm[i];if(!m||Math.abs(p-m.p)>.5){sm[i]={p:p,t:t};return p}
    m.p+=(p-m.p)*(1-Math.exp(-Math.max(0,t-m.t)/1500));m.t=t;return m.p}
  function state(i,t){
    t=t||Date.now();var r=ROUTES[i],p=prog(i,t),sp=speed(i,t),d=liveOn()?fix(i,t):null,ok=liveOn()?fresh(d,t):true;
    var target=p<FR[MINE]?FR[MINE]:(p<FR[4]?FR[4]:FR[MINE]+1);
    var rem=(target-p)*r.km;
    return {p:p,speed:sp,rem:rem,eta:rem/Math.max(sp,15)*60,toStop:p<FR[MINE],toCollege:p>=FR[MINE]&&p<FR[4],over:sp>LIMIT,offline:!ok,seen:d?d.at:0,
      next:(function(){for(var k=0;k<FR.length;k++)if(p<FR[k])return r.stops[k];return r.stops[0]})()};
  }
  function rng(a){return function(){a|=0;a=a+0x6D2B79F5|0;var t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}

  /* ---------- live map ---------- */
  var ICO={plus:'<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',minus:'<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',fit:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>'};
  function LiveMap(el,idx,o){
    o=o||{};this.o=o;this.el=el;this.single=idx.length===1;this.z=1;this.vb={x:0,y:0,w:800,h:520};
    var R=rng(11),b='';
    for(var y=-300;y<900;){var h=40+R()*70,x=-400;while(x<1300){var wd=50+R()*100;b+='<rect x="'+x+'" y="'+y+'" width="'+wd.toFixed(0)+'" height="'+h.toFixed(0)+'" rx="3" fill="'+(R()>.12?'#2a5db0':'#dcb868')+'" fill-opacity="'+(.1+R()*.2).toFixed(2)+'"/>';x+=wd+8+R()*6}y+=h+8+R()*6}
    var streets='<text class="street" x="60" y="415">Mall Road</text><text class="street" x="430" y="150">Canal Road</text><text class="street" x="520" y="470">Ring Road</text>';
    var routes='',stops='',buses='',pop=this.single&&o.popup;
    idx.forEach(function(i){var r=ROUTES[i];
      routes+='<path id="rp'+i+'" d="'+r.path+'" fill="none" stroke="'+r.color+'" stroke-opacity=".28" stroke-width="12" stroke-linecap="round" filter="url(#mb)"/><path d="'+r.path+'" fill="none" stroke="'+r.color+'" stroke-width="3.5" stroke-linecap="round"/><polyline id="tr'+i+'" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>';
      stops+='<g id="sg'+i+'"></g>';
      var chip=pop?'<g class="mpop" transform="translate(20,-52)"><rect width="132" height="40" rx="10"/><text class="t1" x="10" y="17" id="pt1">'+r.bus+'</text><text class="t2" x="10" y="31" id="pt2">Next: --</text></g>':'<g class="chip" transform="translate(16,-18)"><rect width="'+(r.bus.length*7+14)+'" height="20" rx="10" fill="'+r.color+'"/><text x="'+(r.bus.length*3.5+7)+'" y="14" text-anchor="middle" class="mbus">'+r.bus+'</text></g>';
      buses+='<g id="bg'+i+'"><circle r="20" fill="'+r.color+'" fill-opacity=".22"><animate attributeName="r" values="15;26;15" dur="2.6s" repeatCount="indefinite"/></circle><g><rect x="-13" y="-8" width="26" height="16" rx="4.5" fill="'+r.color+'" stroke="#081a3d" stroke-width="2.5"/><rect x="-9.5" y="-5" width="19" height="5.5" rx="1.5" fill="#081a3d" fill-opacity=".85"/><circle cx="-7" cy="8.5" r="3" fill="#081a3d"/><circle cx="7" cy="8.5" r="3" fill="#081a3d"/></g>'+chip+'</g>'});
    el.innerHTML='<svg viewBox="0 0 800 520" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Live route map showing bus positions"><defs><linearGradient id="mg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#040c20"/><stop offset="1" stop-color="#0c2a5e"/></linearGradient><filter id="mb" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6"/></filter></defs><rect x="-400" y="-300" width="1600" height="1100" fill="url(#mg)"/><g transform="rotate(-14 400 260)">'+b+streets+'</g><path d="M-20 90C120 160 260 60 420 140S700 240 830 170" fill="none" stroke="#0a3a86" stroke-opacity=".55" stroke-width="46" stroke-linecap="round" filter="url(#mb)"/>'+routes+stops+buses+'</svg>'
      +'<div class="mctl"><button type="button" data-z="1" aria-label="Zoom in">'+ICO.plus+'</button><button type="button" data-z="-1" aria-label="Zoom out">'+ICO.minus+'</button><button type="button" data-z="0" aria-label="Fit the whole route">'+ICO.fit+'</button></div>'
      +'<div class="compass" aria-hidden="true"><svg viewBox="0 0 40 40"><path d="M20 5l5 15h-10z" fill="#f0d98f"/><path d="M20 35l-5-15h10z" fill="#4a6aa8"/><text x="20" y="4" text-anchor="middle" font-size="7" font-weight="700" fill="#f0d98f" font-family="sans-serif" dy="3">N</text></svg></div>';
    this.svg=el.querySelector('svg');var self=this;
    el.querySelector('.mctl').addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;var d=+b.dataset.z;self.z=d===0?1:Math.min(2.4,Math.max(1,self.z+d*.6));self.immediate=true});
    this.items=idx.map(function(i){
      var path=el.querySelector('#rp'+i),L=path.getTotalLength(),g=el.querySelector('#bg'+i),sg=el.querySelector('#sg'+i),h='';
      ROUTES[i].stops.forEach(function(n,k){var pt=path.getPointAtLength(FR[k]*L),mine=o.mine&&k===MINE&&idx.length===1,last=k===4;
        h+='<g><circle cx="'+pt.x+'" cy="'+pt.y+'" r="'+(mine?10:7)+'" fill="#081a3d" stroke="'+(mine||last?'#f0d98f':ROUTES[i].color)+'" stroke-width="'+(mine?3.5:2.5)+'"/>'+(o.labels?'<text x="'+(last?pt.x-12:pt.x+12)+'" y="'+(pt.y+4)+'"'+(last?' text-anchor="end"':'')+' class="mlabel">'+esc(n)+(mine?' (your stop)':'')+'</text>':'')+'</g>'});
      sg.innerHTML=h;
      return {i:i,path:path,L:L,g:g,chip:g.querySelector('.chip,.mpop'),w:ROUTES[i].bus.length*7+14,tr:el.querySelector('#tr'+i),hist:[],lastH:0,pt:{x:0,y:0}}});
    this.update(Date.now());
  }
  LiveMap.prototype.update=function(t){
    var self=this;
    this.items.forEach(function(it){
      var p=prog(it.i,t),pt=it.path.getPointAtLength(p*it.L);it.pt=pt;
      it.g.setAttribute('transform','translate('+pt.x.toFixed(1)+' '+pt.y.toFixed(1)+')');
      if(t-it.lastH>350){it.lastH=t;it.hist.push(pt.x.toFixed(1)+','+pt.y.toFixed(1));if(it.hist.length>12)it.hist.shift();it.tr.setAttribute('points',it.hist.join(' '))}
      if(it.chip){var wd=self.single&&self.o.popup?132:it.w,left=pt.x>(self.single&&self.o.popup?560:640),up=pt.y<110;
        it.chip.setAttribute('transform','translate('+(left?-wd-20:(self.single&&self.o.popup?20:16))+','+(up?14:(self.single&&self.o.popup?-52:-18))+')');
        if(self.single&&self.o.popup){var s=state(it.i,t),a=it.chip.querySelector('#pt1'),b2=it.chip.querySelector('#pt2');a.textContent=ROUTES[it.i].bus+' · '+Math.round(s.speed)+' km/h';b2.textContent='Next: '+s.next}}
    });
    /* zoom: follow the bus on single maps, centre on the middle otherwise */
    var z=this.z,w=800/z,h=520/z,cx=400,cy=260;
    if(z>1&&this.single){cx=this.items[0].pt.x;cy=this.items[0].pt.y}
    var tx=cx-w/2,ty=cy-h/2,v=this.vb,k=(calm||this.immediate)?1:.14;this.immediate=false;
    if(z===1){tx=0;ty=0}
    v.x+=(tx-v.x)*k;v.y+=(ty-v.y)*k;v.w+=(w-v.w)*k;v.h+=(h-v.h)*k;
    this.svg.setAttribute('viewBox',v.x.toFixed(1)+' '+v.y.toFixed(1)+' '+v.w.toFixed(1)+' '+v.h.toFixed(1));
  };
  LiveMap.prototype.run=function(){var self=this;
    if(calm){setInterval(function(){self.update(Date.now())},1000);return}
    (function f(){if(!self.el.contains(self.svg))return;self.update(Date.now());requestAnimationFrame(f)})()};

  /* ---------- sparkline ---------- */
  function spark(el,vals,limit){
    var W=300,H=56,mn=20,mx=56,n=vals.length;if(n<2)return;
    var pts=vals.map(function(v,i){return [(i/(vals.length-1))*W,H-4-((Math.min(mx,Math.max(mn,v))-mn)/(mx-mn))*(H-12)]});
    var d=pts.map(function(p,i){return (i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)}).join('');
    var ly=H-4-((limit-mn)/(mx-mn))*(H-12),last=pts[pts.length-1];
    el.innerHTML='<defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dcb868" stop-opacity=".35"/><stop offset="1" stop-color="#dcb868" stop-opacity="0"/></linearGradient></defs><line x1="0" x2="'+W+'" y1="'+ly.toFixed(1)+'" y2="'+ly.toFixed(1)+'" stroke="#ff6b6b" stroke-opacity=".5" stroke-dasharray="3 4"/><path d="'+d+'L'+W+' '+H+'L0 '+H+'Z" fill="url(#sg)"/><path d="'+d+'" fill="none" stroke="#dcb868" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="'+last[0].toFixed(1)+'" cy="'+last[1].toFixed(1)+'" r="4" fill="#f0d98f" stroke="#081a3d" stroke-width="2"/>'}

  /* ---------- empty state ---------- */
  var EI={bell:'<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z"/><path d="M10 21h4"/><path d="m9.5 12 2 2 3.5-4"/>',mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/><path d="m15.5 16 2 2 3.5-3.5"/>',people:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-5.5 6.5-5.5s6.5 1.9 6.5 5.5"/><path d="M17 5.5a3 3 0 0 1 0 5.5M18.5 15c2 .6 3 2 3 5"/>'};
  function empty(kind,title,text){return '<div class="empty"><svg viewBox="0 0 24 24" aria-hidden="true">'+EI[kind]+'</svg><b>'+title+'</b><span class="sample">'+text+'</span></div>'}

  /* ---------- SOS ---------- */
  function sosDialog(who,bus){
    var d=document.getElementById('sosDlg');
    if(!d){d=document.createElement('dialog');d.id='sosDlg';d.innerHTML='<div class="db"><h3>Send an SOS alert?</h3><p>The transport office and the registered mobile numbers will be alerted immediately with this bus and your details.</p><div class="acts"><button type="button" class="btn ghost" id="sosNo">Cancel</button><button type="button" class="btn danger" id="sosYes">Send SOS</button></div></div>';document.body.appendChild(d);
      d.addEventListener('click',function(e){if(e.target===d)d.close()});d.querySelector('#sosNo').onclick=function(){d.close()}}
    d.querySelector('#sosYes').onclick=function(){var a={type:'sos',who:who,bus:bus},sent=false;
      function go(){if(sent)return;sent=true;SRF.add('alerts',a);d.close();toast('SOS sent. The transport office has been alerted.')}
      if(navigator.geolocation){setTimeout(go,4000);navigator.geolocation.getCurrentPosition(function(p){a.lat=+p.coords.latitude.toFixed(5);a.lng=+p.coords.longitude.toFixed(5);go()},go,{timeout:3500,maximumAge:30000})}else go()};
    d.showModal()}

  /* ---------- page chrome ---------- */
  var MOON='<svg class="moon" viewBox="0 0 24 24"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>',SUN='<svg class="sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  function chrome(label,def){
    var u=user(def),c=document.getElementById('who');if(c)c.textContent=(u.user||def.user)+' · '+label;
    var o=document.getElementById('out');if(o){o.addEventListener('click',function(e){e.preventDefault();signOut().then(function(){location.href='index.html'})});
      var b=document.createElement('button');b.type='button';b.className='theme';b.id='theme';b.setAttribute('aria-label','Switch between dark and light theme');b.innerHTML=MOON+SUN;o.parentNode.insertBefore(b,o.parentNode.firstChild);
      b.addEventListener('click',function(){var r=document.documentElement,l=r.getAttribute('data-theme')==='light';if(l)r.removeAttribute('data-theme');else r.setAttribute('data-theme','light');try{localStorage.setItem('sr_theme',l?'dark':'light')}catch(e){}})}
    var ey=document.querySelector('.eyebrow');if(ey){var d=new Date();ey.textContent+=' · '+d.toLocaleDateString('en-GB',innerWidth<560?{weekday:'short',day:'numeric',month:'short'}:{weekday:'long',day:'numeric',month:'long'})}
    return u}
  function greet(){var h=new Date().getHours();return h<12?'Good morning':h<17?'Good afternoon':'Good evening'}
  function tick(fn,ms){fn();return setInterval(fn,ms||1000)}
  function ready(){
    if(!calm){document.body.classList.add('skel');setTimeout(function(){document.body.classList.remove('skel')},650)}
    document.addEventListener('click',function(e){var a=e.target.closest('a[href]');if(!a||a.target||e.metaKey||e.ctrlKey||e.shiftKey||e.defaultPrevented)return;
      var h=a.getAttribute('href');if(!h||h.charAt(0)==='#'||/^(https?:|mailto:|tel:)/.test(h))return;
      if(calm)return;e.preventDefault();document.body.classList.add('leaving');setTimeout(function(){location.href=h},220)});
    window.addEventListener('pageshow',function(){document.body.classList.remove('leaving')})}
  function status(el,over,okText,warnText){el.className='schip'+(over?' warn':'');el.lastElementChild.textContent=over?warnText:okText}

  function watch(){if(liveOn())SRF.watchBuses(function(m){for(var k in m)LIVE[k]=m[k]})}
  w.SR={watch:watch,LL:LL,LIVE:LIVE,STALE:STALE,project:project,setStop:function(k){MINE=k;SR.MINE=k},S:S,user:user,toast:toast,ago:ago,esc:esc,tween:tween,countUp:countUp,ROUTES:ROUTES,FR:FR,MINE:MINE,LIMIT:LIMIT,state:state,speed:speed,prog:prog,LiveMap:LiveMap,spark:spark,empty:empty,sosDialog:sosDialog,chrome:chrome,greet:greet,tick:tick,ready:ready,status:status};
  document.addEventListener('DOMContentLoaded',ready);if(document.readyState!=='loading')ready();
})(window);