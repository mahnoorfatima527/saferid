(function(){
  var $=function(i){return document.getElementById(i)},role='student',m=$('m');
  function pick(r){role=r;document.querySelectorAll('.role').forEach(function(b){b.setAttribute('aria-pressed',b.dataset.role===r)});
    $('stu').hidden=r!=='student';$('stf').hidden=r==='student';$('idl').textContent='Driver / instructor ID'}
  document.querySelectorAll('.role').forEach(function(b){b.addEventListener('click',function(){pick(b.dataset.role)})});
  pick('student');
  $('routes').innerHTML=GTG.STOPS.map(function(n,i){return '<label><input type="radio" name="stop" value="'+i+'"> R'+(i+1)+' · '+GTG.esc(n)+'</label>'}).join('');
  $('ph').addEventListener('input',function(){var d=this.value.replace(/\D/g,'');if(d.indexOf('92')===0&&d.length>10)d=d.slice(2);if(d[0]==='0')d=d.slice(1);this.value=d.slice(0,10)});
  $('fn').addEventListener('input',function(){this.value=this.value.replace(/[^A-Za-z ]/g,'')});
  function say(t,ok){m.className='msg '+(ok?'ok':'err');m.textContent=t}
  /* after a successful sign up, replace the form with a clear confirmation */
  function done(){var c=$('signup');c.innerHTML='<div role="status" style="text-align:center;padding:24px 8px"><svg viewBox="0 0 24 24" width="56" height="56" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:var(--ok)" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m8 12.5 3 3 5-6"/></svg><h2 style="margin:16px 0 8px">Account created</h2><p class="sub" style="font-size:15px">Please wait for admin approval. When the transport office approves it, your username and password are sent to your mobile number and email.</p><p style="margin-top:20px"><a class="btn" href="index.html" style="display:inline-block;text-decoration:none">Back to sign in</a></p></div>';c.scrollIntoView({block:'center'})}
  function v(id){return $(id).value.trim()}
var PHOTO=null;
function showPhoto(d){var p=$('prev');if(!p)return;p.src=d;p.hidden=false;p.parentNode.classList.add('has')}
/* Turns the chosen picture into a passport-size JPEG (350 x 450, 35:45 ratio), at most about 75 KB */
function handlePic(f){
  PHOTO=null;
  if(!f)return;
  if(!/^image\/(jpeg|png)$/.test(f.type)){say('Please choose a JPG or PNG picture.');return}
  if(f.size>5*1024*1024){say('That picture is over 5 MB. Please choose a smaller one.');return}
  var r=new FileReader();
  r.onload=function(){var im=new Image();
    im.onload=function(){
      if(im.height<300){say('This picture is too small. Please use a picture at least 300 pixels tall.');return}
      var rw=im.width,rh=im.width*45/35;if(rh>im.height){rh=im.height;rw=im.height*35/45}
      var c=document.createElement('canvas');c.width=350;c.height=450;
      c.getContext('2d').drawImage(im,(im.width-rw)/2,(im.height-rh)/2,rw,rh,0,0,350,450);
      var out=null;[.85,.7,.55].some(function(q){out=c.toDataURL('image/jpeg',q);return out.length<=100000});
      if(out.length>100000){say('This picture is too large after resizing. Please choose a simpler picture.');return}
      PHOTO=out;showPhoto(out);
    };
    im.onerror=function(){say('This file could not be read as a picture.')};
    im.src=r.result};
  r.readAsDataURL(f);
}
if($('pic'))$('pic').addEventListener('change',function(){handlePic(this.files[0])});
if($('avup')){
  $('avup').addEventListener('click',function(){$('pic').click()});
  $('avup').addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();$('pic').click()}});
}
function readPhoto(){return Promise.resolve(PHOTO)}
  $('sf').addEventListener('submit',function(e){
    e.preventDefault();m.textContent='';
    if(!/^[A-Za-z .'-]{2,}$/.test(v('n')))return say('Please enter your full name using letters only.');
    if(!/^[A-Za-z ]{2,}$/.test(v('fn')))return say("Please enter your father's name using letters only.");
    if(v('cnic').replace(/\D/g,'').length!==13)return say('CNIC must have 13 digits.');
    if(!/^3\d{9}$/.test($('ph').value))return say('Enter your mobile number after +92, for example 3460602252.');
    if(!/^\S+@\S+\.\S+$/.test(v('em')))return say('Please enter a valid email address.');
    if(!PHOTO)return say('Please take your passport-size photo with the camera.');
    var x=role==='student'?['dept','roll']:['sid','trade','scale'];
    for(var k=0;k<x.length;k++)if(!v(x[k]))return say('Please fill in all the fields for your status.');
    if(role==='student'&&!/^\d{2}-[A-Za-z]-\d{2}$/.test(v('roll')))return say('Roll number must look like 24-C-04 (year, letter, number).');
    var st=document.querySelector('input[name="stop"]:checked');
    if(role==='student'){
      if(!$('busd').value)return say('Please select your bus.');
      if(!st)return say('Please choose your route / stop.');
      if(!/^[A-Za-z0-9][A-Za-z0-9\/-]{2,29}$/.test(v('challan')))return say('Please enter the challan ID of your paid transport fee.');
    }
    if(!SRF.live&&!SRF.demo)return say('The server is not connected.');
    var d={name:v('n'),father:v('fn'),cnic:v('cnic').replace(/\D/g,''),phone:'+92'+$('ph').value,email:v('em'),role:role,status:'pending',createdAt:Date.now()};
    x.forEach(function(id){d[id]=v(id)});
    if(role==='student'){d.bus=$('busd').value;d.stop=+st.value;d.challan=v('challan')}
    if(!SRF.live){ /* demo: keep the request in this browser so the admin page can show it */
      var rq=[];try{rq=JSON.parse(localStorage.getItem('sr_requests')||'[]')}catch(e){}
      if(rq.some(function(r){return r.email===d.email&&r.status!=='declined'}))return say('A request with this email is already waiting for approval.');
      d.id='rq'+Date.now();rq.unshift(d);try{localStorage.setItem('sr_requests',JSON.stringify(rq))}catch(e){}
      return done()}
    var btn=$('go');btn.disabled=true;btn.classList.add('busy');
    readPhoto().then(function(ph){if(ph)d.photo=ph;return SRF.signup(d)}).then(function(){done()})
      .catch(function(e){say(e&&e.error==='challan_used'?'This challan ID has already been used. Please check it.':e&&e.error==='challan'?'Please check the challan ID.':e&&e.error==='stop'?'Please select your bus and stop.':e&&e.error==='roll_used'?'This roll number is already used. Please check it and try again.':e&&e.error==='roll_format'?'Roll number must look like 24-C-04 (year, letter, number).':e&&e.error==='photo'?'Your photo is too large. Please choose a smaller picture (under 75 KB after resizing).':e&&e.error==='email_taken'?'This email is already used by another account.':e&&e.error==='has_account'?'This CNIC already has an account.':e&&e.error==='duplicate'?'A request with this email or CNIC is already waiting for approval.':'The request could not be sent. Please check your connection and try again.')})
      .then(function(){btn.disabled=false;btn.classList.remove('busy')})});
})();