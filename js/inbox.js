/* In-app notifications (all dashboards): a bell in the header with the unread count, a list, and a toast for new ones.
   These are stored on the server, so they work even when browser/phone push is not set up or not allowed.
   Trip started / ended, change request decisions, SOS acknowledgements, office replies, new requests (admin). */
(function(w){
  if(!w.SRF||!SRF.notifications)return;
  var btn,pop,list,cnt,lastTop=null,items=[];
  function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  function when(t){var d=new Date(t);return d.toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}
  function pushNote(){
    if(!('Notification' in w))return 'This browser cannot show phone notifications; they appear here instead.';
    if(Notification.permission==='granted')return 'Phone / browser notifications are allowed on this device.';
    if(Notification.permission==='denied')return 'Phone notifications are blocked for this site; they appear here instead.';
    return 'Tap "Alert sound" at the bottom to also allow phone notifications.'}
  function build(){
    var host=document.querySelector('.who');if(!host)return false;
    btn=document.createElement('button');btn.type='button';btn.className='inbox-btn';btn.id='inboxBtn';btn.setAttribute('aria-label','Notifications');btn.setAttribute('aria-expanded','false');
    btn.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z"/><path d="M10 21h4"/></svg><span class="cnt" hidden>0</span>';
    host.insertBefore(btn,host.firstChild);cnt=btn.querySelector('.cnt');
    pop=document.createElement('div');pop.className='inbox-pop';pop.id='inboxPop';pop.hidden=true;pop.setAttribute('role','dialog');pop.setAttribute('aria-label','Notifications');
    pop.innerHTML='<h3>Notifications</h3><ul id="inboxList"></ul><p class="note" id="inboxNote"></p>';document.body.appendChild(pop);list=pop.querySelector('ul');
    btn.addEventListener('click',function(){pop.hidden=!pop.hidden;btn.setAttribute('aria-expanded',String(!pop.hidden));
      if(!pop.hidden){pop.querySelector('#inboxNote').textContent=pushNote();var un=items.filter(function(x){return !x.readAt}).map(function(x){return x.id});if(un.length)SRF.markRead(un).then(load,function(){})}});
    document.addEventListener('click',function(e){if(!pop.hidden&&!pop.contains(e.target)&&!btn.contains(e.target)){pop.hidden=true;btn.setAttribute('aria-expanded','false')}});
    return true}
  function render(d){
    items=d.items||[];cnt.textContent=d.unread>99?'99+':d.unread;cnt.hidden=!d.unread;
    list.innerHTML=items.map(function(x){return '<li class="'+(x.readAt?'':'unread')+'"><b>'+esc(x.title)+'</b><span>'+esc(x.body)+'</span><time>'+esc(when(x.at))+'</time></li>'}).join('')||'<li><span>No notifications yet.</span></li>';
    var top=items[0]?items[0].id:0;
    if(lastTop!==null&&top>lastTop){var fresh=items.filter(function(x){return x.id>lastTop&&!x.readAt});if(fresh.length&&w.SR&&SR.toast)SR.toast(fresh[0].title+(fresh.length>1?' (+'+(fresh.length-1)+' more)':''))}
    lastTop=top;
    if(w.SRINBOX&&SRINBOX.onItems)try{SRINBOX.onItems(items)}catch(e){}}
  function load(){SRF.notifications().then(render,function(){})}
  function start(){if(!build())return;load();setInterval(load,15000)}
  w.SRINBOX=w.SRINBOX||{};w.SRINBOX.refresh=load;
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',function(){setTimeout(start,800)});else setTimeout(start,800);
})(window);
