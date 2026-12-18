/* SafeRide street map layer (replaces js/gmap.js and the inline OpenStreetMap script).
   - Google Maps when a browser key is available (window.GOOGLE_MAPS_KEY in js/gmap-config.js, or GOOGLE_MAPS_BROWSER_KEY
     on the server, read from /api/public-config); otherwise OpenStreetMap (Leaflet), which needs no key.
   - The bus marker is placed ONLY at the coordinates actually received from the selected GPS source (SR.LIVE).
     No fix -> no bus marker and a "No location received yet" note. Stale fix -> dimmed marker labelled "Last known".
   - Route lines are drawn from the route's stops (database) or, for the three original sample routes, their sketch. */
(function(w){
  if(!w.SR||!SR.LiveMap)return;
  var Orig=SR.LiveMap,pend=[],built=[],prov=null,ready=false,hs=[];
  var CITY={lat:32.5742,lng:74.0790,z:12};   /* map view only when nothing is known (Gujrat); never shown as a bus */
  var STYLE=[{elementType:'geometry',stylers:[{color:'#0f2447'}]},{elementType:'labels.text.fill',stylers:[{color:'#8FA6C9'}]},{elementType:'labels.text.stroke',stylers:[{color:'#0a1a36'}]},
    {featureType:'road',elementType:'geometry',stylers:[{color:'#1d3b6c'}]},{featureType:'road',elementType:'geometry.stroke',stylers:[{color:'#16305c'}]},
    {featureType:'water',elementType:'geometry',stylers:[{color:'#081a3d'}]},{featureType:'poi',stylers:[{visibility:'off'}]},{featureType:'transit',stylers:[{visibility:'off'}]},
    {featureType:'administrative',elementType:'geometry.stroke',stylers:[{color:'#dcb868'},{weight:.4}]}];
  function at(pts,f){var L=[0],i;for(i=1;i<pts.length;i++)L.push(L[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
    var d=Math.min(Math.max(f,0),.9999)*L[L.length-1];for(i=1;i<L.length-1&&L[i]<d;i++);
    var k=(d-L[i-1])/((L[i]-L[i-1])||1);return{lat:pts[i-1][0]+(pts[i][0]-pts[i-1][0])*k,lng:pts[i-1][1]+(pts[i][1]-pts[i-1][1])*k}}
  function info(r){var d=SR.LIVE[r.id];if(!d||d.lat==null)return null;var live=SR.isFresh(d);
    return {lat:+d.lat,lng:+d.lng,live:live,html:'<div style="color:#0a1a36;font:600 13px Inter,system-ui,sans-serif;line-height:1.45"><b>'+SR.esc(r.bus)+'</b><br>'
      +(live?'Live':'Last known location')+' · '+SR.esc(SR.srcName(d.source))+'<br>'+(live?Math.round(d.speed||0)+' km/h · ':'')+'updated '+SR.esc(SR.ago(d.at))+'<br><span style="font-weight:500">'+(+d.lat).toFixed(5)+', '+(+d.lng).toFixed(5)+'</span></div>'}}
  function note(h,txt){if(!h.note){h.note=document.createElement('div');h.note.className='lm-note';h.note.setAttribute('role','status');
      h.note.style.cssText='position:absolute;right:10px;top:10px;z-index:500;max-width:calc(100% - 80px);text-align:right;padding:6px 10px;border-radius:10px;font:600 12px Inter,system-ui,sans-serif;background:rgba(8,26,61,.88);color:#f0d98f;border:1px solid rgba(220,184,104,.45);pointer-events:none';h.box.appendChild(h.note)}
    h.note.textContent=txt;h.note.style.display=txt?'':'none'}

  /* ---------- provider adapters ---------- */
  var G={
    map:function(div){return new google.maps.Map(div,{styles:STYLE,disableDefaultUI:true,zoomControl:true,fullscreenControl:true,backgroundColor:'#0f2447',gestureHandling:'cooperative',keyboardShortcuts:false,center:CITY,zoom:CITY.z})},
    line:function(m,pts,color){return new google.maps.Polyline({map:m,path:pts.map(function(p){return{lat:p[0],lng:p[1]}}),strokeColor:color,strokeOpacity:.9,strokeWeight:4})},
    stop:function(m,p,name,mine){return new google.maps.Marker({map:m,position:p,title:name,zIndex:mine?5:2,icon:{path:google.maps.SymbolPath.CIRCLE,scale:mine?9:6,fillColor:mine?'#dcb868':'#081a3d',fillOpacity:1,strokeColor:'#f0d98f',strokeWeight:2}})},
    bus:function(m,r,iw){var k=new google.maps.Marker({map:null,title:r.bus,zIndex:10,label:{text:r.bus,color:'#0a1a36',fontSize:'11px',fontWeight:'700'},icon:{path:'M-26,-9 H26 V9 H-26 Z',fillColor:r.color,fillOpacity:1,strokeColor:'#0a1a36',strokeWeight:2,scale:1,labelOrigin:new google.maps.Point(0,0)}});
      k.addListener('click',function(){var x=info(r);if(x){iw.setContent(x.html);iw.open(m,k)}});return k},
    show:function(k,m,x){k.setPosition({lat:x.lat,lng:x.lng});k.setOpacity(x.live?1:.5);if(!k.getMap())k.setMap(m)},
    hide:function(k){if(k.getMap())k.setMap(null)},
    remove:function(o){o.setMap(null)},
    fit:function(m,pts){if(!pts.length){m.setCenter(CITY);m.setZoom(CITY.z);return}if(pts.length===1){m.setCenter({lat:pts[0][0],lng:pts[0][1]});m.setZoom(15);return}
      var b=new google.maps.LatLngBounds();pts.forEach(function(p){b.extend({lat:p[0],lng:p[1]})});m.fitBounds(b,40)},
    inView:function(m,x){var b=m.getBounds();return !b||b.contains({lat:x.lat,lng:x.lng})},
    pan:function(m,x){m.panTo({lat:x.lat,lng:x.lng})},
    popup:function(){return new google.maps.InfoWindow()},
    resize:function(m){google.maps.event.trigger(m,'resize')}
  };
  var O={
    map:function(div){var m=L.map(div,{zoomControl:true,attributionControl:true}).setView([CITY.lat,CITY.lng],CITY.z);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(m);return m},
    line:function(m,pts,color){return L.polyline(pts,{color:color,weight:4,opacity:.9}).addTo(m)},
    stop:function(m,p,name,mine){return L.circleMarker([p.lat,p.lng],{radius:mine?8:5,color:'#f0d98f',weight:2,fillColor:mine?'#dcb868':'#081a3d',fillOpacity:1}).bindTooltip(SR.esc(name)).addTo(m)},
    bus:function(m,r){var k=L.marker([CITY.lat,CITY.lng],{zIndexOffset:1000,icon:L.divIcon({className:'osm-bus',iconSize:null,
      html:'<div style="background:'+r.color+';color:#0a1a36;font:700 11px Inter,sans-serif;padding:3px 7px;border-radius:6px;border:2px solid #0a1a36;white-space:nowrap">'+SR.esc(r.bus)+'</div>'})});
      k.bindPopup(function(){var x=info(r);return x?x.html:'No location'});return k},
    show:function(k,m,x){k.setLatLng([x.lat,x.lng]);k.setOpacity(x.live?1:.5);if(!m.hasLayer(k))k.addTo(m)},
    hide:function(k){k.remove()},
    remove:function(o){o.remove()},
    fit:function(m,pts){if(!pts.length){m.setView([CITY.lat,CITY.lng],CITY.z);return}if(pts.length===1){m.setView(pts[0],15);return}m.fitBounds(pts,{padding:[40,40]})},
    inView:function(m,x){return m.getBounds().contains([x.lat,x.lng])},
    pan:function(m,x){m.panTo([x.lat,x.lng])},
    popup:function(){return null},
    resize:function(m){m.invalidateSize()}
  };

  function build(el,idx,o){
    var A=prov==='google'?G:O,h=el._lm;
    if(h)h.clear();
    else{
      var box=document.createElement('div');box.className='map-street lm '+(prov==='google'?'gm':'osm');
      el.parentNode.insertBefore(box,el.nextSibling);
      var inner=document.createElement('div');inner.style.cssText='position:absolute;inset:0';box.appendChild(inner);
      h=el._lm={el:el,box:box,A:A,map:A.map(inner),items:[],clear:function(){h.items.forEach(function(x){A.remove(x)});h.items=[];clearInterval(h.t);h.fitted=false}};
      el.style.display='none';hs.push(h);
    }
    var map=h.map,pts=[],buses=[],iw=A.popup(),single=idx.length===1;
    idx.forEach(function(i){
      var r=SR.ROUTES[i];if(!r)return;var line=SR.LL[r.id];
      if(line&&line.length>1){line.forEach(function(p){pts.push(p)});h.items.push(A.line(map,line,r.color));
        if(r.realStops)r.realStops.forEach(function(s,k){h.items.push(A.stop(map,{lat:s.lat,lng:s.lng},s.name,o&&o.mine&&s.order===SR.MINE))});
        else r.stops.forEach(function(n,k){h.items.push(A.stop(map,at(line,SR.FR[k]),n,o&&o.mine&&k===SR.MINE))})}
      var k=A.bus(map,r,iw);h.items.push(k);buses.push({k:k,r:r})});
    function tick(){
      var shown=[],last=null,anyLive=false;
      buses.forEach(function(b){var x=info(b.r);if(x){A.show(b.k,map,x);shown.push([x.lat,x.lng]);if(x.live)anyLive=true;else last=last||x}else A.hide(b.k)});
      if(!h.fitted){h.fitted=true;h.had=shown.length>0;A.fit(map,pts.concat(shown))}
      else if(single&&shown.length){var x0={lat:shown[0][0],lng:shown[0][1]};if(!h.had){h.had=true;A.fit(map,pts.concat(shown))}else if(!A.inView(map,x0))A.pan(map,x0)}
      var d=single&&buses[0]?SR.LIVE[buses[0].r.id]:null;
      note(h,!shown.length?(single?'No location received yet for '+(buses[0]?buses[0].r.bus:'this bus'):'No bus location received yet')
        :(single&&d&&!anyLive?'Last known location · '+SR.ago(d.at):''));
    }
    h.had=false;tick();h.t=setInterval(tick,1000);
    setTimeout(function(){A.resize(map)},60);
  }
  function flush(){ready=true;pend.splice(0).forEach(function(a){built.push(a);build(a[0],a[1],a[2])})}
  function loadOsm(){
    prov='osm';
    var css=document.createElement('link');css.rel='stylesheet';css.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';document.head.appendChild(css);
    var js=document.createElement('script');js.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';js.onload=flush;
    js.onerror=function(){console.warn('Street map could not load; the schematic map stays.');pend=[]};document.head.appendChild(js)}
  function loadGoogle(key){
    prov='google';
    w.__srMapsReady=flush;
    w.gm_authFailure=function(){console.warn('Google Maps key was rejected; switching to OpenStreetMap.');
      hs.forEach(function(h){h.clear();h.box.remove();h.el._lm=null});hs=[];ready=false;pend=built.splice(0);loadOsm()};
    var s=document.createElement('script');s.async=true;s.src='https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(key)+'&v=weekly&callback=__srMapsReady';
    s.onerror=function(){ready=false;loadOsm()};document.head.appendChild(s)}
  var k0=w.GOOGLE_MAPS_KEY;
  (k0&&k0.indexOf('PASTE')<0?Promise.resolve(k0):(w.SRF&&SRF.publicConfig?SRF.publicConfig().then(function(c){return c&&c.mapsKey||''},function(){return ''}):Promise.resolve('')))
    .then(function(key){if(key)loadGoogle(key);else loadOsm()});

  w.SRMAPS={refresh:function(){hs.forEach(function(h){h.A.resize(h.map);h.fitted=false})}};
  SR.LiveMap=function(el,idx,o){var m=new Orig(el,idx,o);if(ready){built.push([el,idx,o]);build(el,idx,o)}else pend.push([el,idx,o]);return m};
})(window);
