/* SafeRide shared dashboard code: storage, SOS, messages and motion helpers. */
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

  var LIMIT=45;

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

  w.SR={S:S,user:user,toast:toast,ago:ago,esc:esc,tween:tween,countUp:countUp,LIMIT:LIMIT,spark:spark,empty:empty,sosDialog:sosDialog,chrome:chrome,greet:greet,tick:tick,ready:ready,status:status};
  document.addEventListener('DOMContentLoaded',ready);if(document.readyState!=='loading')ready();
})(window);