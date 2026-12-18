/* SafeRide full-page background: a big navy night map with gold bus routes and buses driving along them.
   Added once, behind everything, on every page. */
(function(){
  if(document.querySelector('.pgbg'))return;
  var R1='M-100 700 C 200 780 380 520 700 560 S 1100 760 1350 540 S 1600 300 1720 330',
      R2='M-100 200 C 250 120 420 360 760 300 S 1150 80 1400 240 S 1600 400 1720 380',
      R3='M300 -60 C 360 220 640 330 600 560 S 760 820 900 980';
  var svg='<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" focusable="false">'
   +'<g class="gr"><path d="M-100 460L1700 250"/><path d="M-100 860L1700 640"/><path d="M1000 -50L1250 980"/><path d="M60 -50L260 980"/></g>'
   +'<path class="rt r1" d="'+R1+'"/><path class="rt r2" d="'+R2+'"/><path class="rt r3" d="'+R3+'"/>'
   +'<circle class="st" cx="700" cy="560" r="7"/><circle class="st" cx="1350" cy="540" r="7"/>'
   +'<circle class="st" cx="760" cy="300" r="7"/><circle class="st" cx="1400" cy="240" r="7"/><circle class="st" cx="600" cy="560" r="7"/>'
   +'<circle class="bus b1" r="8"/><circle class="bus b2" r="8"/><circle class="bus b3" r="8"/>'
   +'</svg>';
  var el=document.createElement('div');
  el.className='pgbg';el.setAttribute('aria-hidden','true');
  el.innerHTML='<i class="g1"></i><i class="g2"></i><i class="g3"></i>'+svg;
  var host=document.querySelector('.screen');
  if(host){el.classList.add('in');host.appendChild(el)}
  else{(document.body||document.documentElement).insertBefore(el,document.body.firstChild)}
})();