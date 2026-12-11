/* Google Maps layer for SafeRide: replaces the schematic map with a real map once a key is set in js/gmap-config.js. */
(function(w){
  var KEY=w.GOOGLE_MAPS_KEY;
  if(!KEY||KEY.indexOf('PASTE')>=0||!w.SR||!SR.LiveMap)return;
  var LL=SR.LL; /* route coordinates live in js/dash.js */
  var STYLE=[{elementType:'geometry',stylers:[{color:'#0f2447'}]},{elementType:'labels.text.fill',stylers:[{color:'#8FA6C9'}]},{elementType:'labels.text.stroke',stylers:[{color:'#0a1a36'}]},
    {featureType:'road',elementType:'geometry',stylers:[{color:'#1d3b6c'}]},{featureType:'road',elementType:'geometry.stroke',stylers:[{color:'#16305c'}]},
    {featureType:'water',elementType:'geometry',stylers:[{color:'#081a3d'}]},{featureType:'poi',stylers:[{visibility:'off'}]},{featureType:'transit',stylers:[{visibility:'off'}]},
    {featureType:'administrative',elementType:'geometry.stroke',stylers:[{color:'#dcb868'},{weight:.4}]}];
  var Orig=SR.LiveMap,pend=[],ready=false,hs=[];
  function at(pts,f){var L=[0],i;for(i=1;i<pts.length;i++)L.push(L[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
    var d=Math.min(Math.max(f,0),.9999)*L[L.length-1];for(i=1;i<L.length-1&&L[i]<d;i++);
    var k=(d-L[i-1])/((L[i]-L[i-1])||1);return{lat:pts[i-1][0]+(pts[i][0]-pts[i-1][0])*k,lng:pts[i-1][1]+(pts[i][1]-pts[i-1][1])*k}}
  function build(el,idx,o){
    var h=el._gm;
    if(h)h.clear();else{
      var d=document.createElement('div');d.className='map gm';el.parentNode.insertBefore(d,el.nextSibling);
      h=el._gm={map:new google.maps.Map(d,{styles:STYLE,disableDefaultUI:true,zoomControl:true,fullscreenControl:true,backgroundColor:'#0f2447',gestureHandling:'cooperative',keyboardShortcuts:false}),items:[],
        clear:function(){h.items.forEach(function(x){x.setMap(null)});h.items=[];clearInterval(h.t)}};
      el.style.display='none';hs.push(h);
    }
    var map=h.map,b=new google.maps.LatLngBounds(),iw=new google.maps.InfoWindow(),buses=[];
    idx.forEach(function(i){
      var r=SR.ROUTES[i],pts=LL[r.id];if(!pts)return;
      var path=pts.map(function(p){return{lat:p[0],lng:p[1]}});path.forEach(function(p){b.extend(p)});
      h.items.push(new google.maps.Polyline({map:map,path:path,strokeColor:r.color,strokeOpacity:.9,strokeWeight:4}));
      r.stops.forEach(function(n,k){var mine=o&&o.mine&&k===SR.MINE;
        h.items.push(new google.maps.Marker({map:map,position:at(pts,SR.FR[k]),title:n,zIndex:mine?5:2,icon:{path:google.maps.SymbolPath.CIRCLE,scale:mine?9:6,fillColor:mine?'#dcb868':'#081a3d',fillOpacity:1,strokeColor:'#f0d98f',strokeWeight:2}}))});
      var bus=new google.maps.Marker({map:map,position:path[0],title:r.bus,zIndex:10,icon:{path:'M-10,-6 H10 V6 H-10 Z',fillColor:r.color,fillOpacity:1,strokeColor:'#0a1a36',strokeWeight:2,scale:1.1}});
      bus.addListener('click',function(){var s=SR.state(i);iw.setContent('<div style="color:#0a1a36;font:600 13px Inter,sans-serif"><b>'+SR.esc(r.bus)+'</b><br>'+(s.offline&&SRF.live?'No signal':Math.round(s.speed)+' km/h')+' · next: '+SR.esc(s.next)+'</div>');iw.open(map,bus)});
      h.items.push(bus);buses.push([bus,i,pts]);
    });
    h.b=b;map.fitBounds(b,40);
    function tick(){buses.forEach(function(x){x[0].setPosition(at(x[2],SR.state(x[1]).p))})}
    tick();h.t=setInterval(tick,1000);
  }
  w.__srMapsReady=function(){ready=true;pend.splice(0).forEach(function(a){build(a[0],a[1],a[2])})};
  w.gm_authFailure=function(){console.warn('Google Maps key was rejected; using the schematic map.');
    hs.forEach(function(h){h.clear()});document.querySelectorAll('.gm').forEach(function(d){d.remove()});document.querySelectorAll('.map').forEach(function(m){m.style.display=''});ready=false;pend=[];SR.LiveMap=Orig};
  /* a map that was built while hidden needs a refresh when its tab is shown */
  w.SRMAPS={refresh:function(){hs.forEach(function(h){google.maps.event.trigger(h.map,'resize');if(h.b)h.map.fitBounds(h.b,40)})}};
  SR.LiveMap=function(el,idx,o){var m=new Orig(el,idx,o);if(ready)build(el,idx,o);else pend.push([el,idx,o]);return m};
  var s=document.createElement('script');s.async=true;s.src='https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(KEY)+'&v=weekly&callback=__srMapsReady';document.head.appendChild(s);
})(window);