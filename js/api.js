/* SafeRide <-> server (MySQL). Exposes window.SRF with the same functions the pages already use. */
(function(w){
  var F={live:true,demo:false,local:false,why:''},BASE=w.SAFERIDE_API||'';
  var HOME={student:'student.html',driver:'driver.html',admin:'admin.html'};
  F.home=HOME;
  function tok(){return sessionStorage.getItem('sr_token')||localStorage.getItem('sr_token')||''}
  function clear(){sessionStorage.removeItem('sr_token');localStorage.removeItem('sr_token')}
  function req(method,path,body){
    var h={'Content-Type':'application/json'},t=tok();if(t)h.Authorization='Bearer '+t;
    return fetch(BASE+'/api'+path,{method:method,headers:h,body:body===undefined?undefined:JSON.stringify(body)}).then(function(r){
      return r.json().catch(function(){return {}}).then(function(d){if(!r.ok){d.status=r.status;throw d}return d})},function(){throw {offline:1}})}
  F.signIn=function(id,pw,keep){
    return req('POST','/login',{username:id,password:pw}).then(function(d){
      clear();(keep?localStorage:sessionStorage).setItem('sr_token',d.token);return {role:d.role,href:HOME[d.role],name:d.name}},
      function(e){throw e.offline?e:e.status===403?{declined:1}:{}})};
  F.auth={signOut:function(){clear();return Promise.resolve()}};
  F.guard=function(role,run){
    req('GET','/me').then(function(p){
      if(p.role!==role){clear();location.replace('index.html');return}
      try{sessionStorage.setItem('sr_user',JSON.stringify({role:p.role,user:p.name,father:p.father||'',email:p.email||'',dept:p.dept||'',roll:p.roll||'',phone:p.phone||'',busId:p.busId||'',stop:p.stop==null?'':p.stop}))}catch(e){}
      try{window.dispatchEvent(new Event('sr-user'))}catch(e){}
      /* the real buses (and their route codes) from the database, so every page lists the buses that exist */
      Promise.all([req('GET','/buses').then(function(list){if(w.SR&&SR.registerBuses)SR.registerBuses(list)},function(){}),
        req('GET','/public-config').then(function(c){if(w.SR&&c){if(c.speedLimit)SR.LIMIT=+c.speedLimit;if(c.hardwareFreshS)SR.HW_FRESH=c.hardwareFreshS*1000;if(c.phoneFreshS)SR.PHONE_FRESH=c.phoneFreshS*1000}},function(){})]).then(function(){run()})},
      function(e){if(e&&e.offline){F.offline=true;if(w.SR&&SR.toast)SR.toast('Cannot reach the SafeRide server. Check the connection; the page will retry.',true);setTimeout(function(){F.guard(role,run)},5000);return}clear();location.replace('index.html')})};
  var EP={alerts:'/alerts',complaints:'/complaints',busLog:'/buslog',myComplaints:'/complaints/mine'};
  F.add=function(col,data){data.at=Date.now();return req('POST',EP[col],data)};
  function poll(path,cb,ms){function go(){req('GET',path).then(cb,function(){})}go();setInterval(go,ms)}
  F.list=function(col,cb){if(EP[col])poll(EP[col],cb,col==='myComplaints'?10000:3000)};
  F.remove=function(col,item){return req('DELETE',EP[col]+'/'+item.id)};
  F.clear=function(col){return req('DELETE',EP[col])};
  F.publishLocation=function(id,d){return req('POST','/location',d)};
  F.watchBuses=function(cb){poll('/live',cb,3000)};
  F.listUsers=function(cb){poll('/users',function(a){cb(a)},5000)};
  F.listRequests=function(cb){poll('/requests',cb,5000)};
  F.updateUser=function(uid,data){return req('PATCH','/users/'+uid,data)};
  F.changePassword=function(cur,next){return req('POST','/me/password',{current:cur,next:next})};
  F.saveRoute=function(route,stop){return req('PATCH','/me/route',{route:route,stop:stop})};
  F.me=function(){return req('GET','/me')};
  F.myStops=function(){return req('GET','/me/stops')};
  F.saveStop=function(n){return req('PATCH','/me/route',{stop:n})};
  F.issue=function(r){return req('POST','/requests/'+r.id+'/approve')};
  F.decline=function(id){return req('POST','/requests/'+id+'/decline')};
  F.signup=function(d){return req('POST','/signup',d)};
  F.feed=function(q){return req('GET','/alerts/feed'+(q||''))};
  F.pushKey=function(){return req('GET','/push/key')};
  F.pushSub=function(sub){return req('POST','/push/subscribe',sub)};
  F.alertNumber=function(){return req('GET','/alert-number')};
  /* complaints (used by the student and admin pages) */
  F.myComplaints=function(){return req('GET','/complaints/mine')};
  F.editComplaint=function(id,d){return req('PATCH','/complaints/'+encodeURIComponent(id),d)};
  F.reply=function(id,d){return req('POST','/complaints/'+encodeURIComponent(id)+'/reply',d)};
  /* dual GPS: buses, unified live location, devices, histories */
  F.buses=function(){return req('GET','/buses')};
  F.busesLive=function(){return req('GET','/buses/live')};
  F.busLive=function(id){return req('GET','/buses/'+id+'/live')};
  F.watchFleet=function(cb,ms){poll('/buses/live',cb,ms||3000)};
  F.addBus=function(d){return req('POST','/buses',d)};
  F.updateBus=function(id,d){return req('PATCH','/buses/'+id,d)};
  F.setGpsSource=function(id,mode){return req('PUT','/buses/'+id+'/gps-source',{mode:mode})};
  F.busHistory=function(id,source,limit){return req('GET','/buses/'+id+'/history?source='+encodeURIComponent(source||'unified')+'&limit='+(limit||100))};
  F.devices=function(){return req('GET','/devices')};
  F.unknownDevices=function(){return req('GET','/devices/unknown')};
  F.addDevice=function(d){return req('POST','/devices',d)};
  F.updateDevice=function(id,d){return req('PATCH','/devices/'+id,d)};
  F.deleteDevice=function(id){return req('DELETE','/devices/'+id)};
  F.deviceHistory=function(id,limit){return req('GET','/devices/'+id+'/history?limit='+(limit||50))};
  F.deviceEvents=function(id,limit){return req('GET','/devices/'+id+'/events?limit='+(limit||50))};
  F.gpsConfig=function(){return req('GET','/gps/config')};
  F.myAlerts=function(){return req('GET','/alerts/mine')};
  F.publicConfig=function(){return req('GET','/public-config')};
  /* trips */
  F.startTrip=function(d){return req('POST','/trips/start',d)};
  F.endTrip=function(d){return req('POST','/trips/end',d||{})};
  F.adminEndTrip=function(id,note){return req('POST','/trips/'+encodeURIComponent(id)+'/end',{note:note||''})};
  F.currentTrip=function(){return req('GET','/trips/current')};
  F.trips=function(q){return req('GET','/trips'+(q||''))};
  /* manual SOS emergencies */
  F.sendSos=function(d){return req('POST','/emergencies',d)};
  F.mySos=function(){return req('GET','/emergencies/mine')};
  F.emergencies=function(st){return req('GET','/emergencies?status='+encodeURIComponent(st||'open'))};
  F.ackEmergency=function(id){return req('POST','/emergencies/'+encodeURIComponent(id)+'/acknowledge',{})};
  F.resolveEmergency=function(id,note){return req('POST','/emergencies/'+encodeURIComponent(id)+'/resolve',{note:note||''})};
  /* automatic alerts lifecycle */
  F.alertsList=function(st){return req('GET','/alerts?status='+encodeURIComponent(st||'open'))};
  F.ackAlert=function(id){return req('POST','/alerts/'+encodeURIComponent(id)+'/acknowledge',{})};
  F.resolveAlert=function(id,note){return req('POST','/alerts/'+encodeURIComponent(id)+'/resolve',{note:note||''})};
  /* bus + stop assignment */
  F.publicRoutes=function(){return req('GET','/public/routes')};
  F.myAssignment=function(){return req('GET','/me/assignment')};
  F.requestChange=function(d){return req('POST','/assignment-requests',d)};
  F.cancelChange=function(id){return req('POST','/assignment-requests/'+encodeURIComponent(id)+'/cancel',{})};
  F.changeRequests=function(st){return req('GET','/assignment-requests?status='+encodeURIComponent(st||'pending'))};
  F.approveChange=function(id,note){return req('POST','/assignment-requests/'+encodeURIComponent(id)+'/approve',{note:note||''})};
  F.rejectChange=function(id,note){return req('POST','/assignment-requests/'+encodeURIComponent(id)+'/reject',{note:note||''})};
  F.setAssignment=function(uid,d){return req('PUT','/students/'+encodeURIComponent(uid)+'/assignment',d)};
  F.assignmentHistory=function(uid){return req('GET',uid?'/students/'+encodeURIComponent(uid)+'/assignment-history':'/assignment-history')};
  F.myAssignmentHistory=function(){return req('GET','/me/assignment-history')};
  /* drivers, stops, source history */
  F.createDriver=function(d){return req('POST','/drivers',d)};
  F.resetDriverPassword=function(id){return req('POST','/drivers/'+encodeURIComponent(id)+'/reset-password',{})};
  F.setStop=function(id,d){return req('PATCH','/stops/'+encodeURIComponent(id),d)};
  F.sourceEvents=function(id){return req('GET','/buses/'+encodeURIComponent(id)+'/source-events?limit=30')};
  /* in-app notifications */
  F.notifications=function(){return req('GET','/notifications')};
  F.markRead=function(ids){return req('POST','/notifications/read',{ids:ids||null})};
  F.makePw=F.makeUser=function(){return ''};
  w.SRF=F;
  document.addEventListener('DOMContentLoaded',function(){
    fetch(BASE+'/api/health').then(function(r){if(!r.ok)throw 0},function(){throw 0}).catch(function(){
      var b=document.createElement('div');b.style.cssText='position:fixed;left:12px;bottom:12px;z-index:99;padding:6px 12px;border-radius:999px;font:600 12px system-ui;color:#fff;background:#b42332';
      b.textContent=BASE?'Cannot reach the SafeRide server ('+BASE+').':'Server not running. Start it with: npm start (in the server folder)';document.body.appendChild(b)})});
})(window);