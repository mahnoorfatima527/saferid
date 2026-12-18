/* Transport office contact details shown in the "Need assistance?" panel.
   Fill these in; any field left empty is simply not shown. */
var CONTACT={phone:'0346 0602252',email:'SmartRideTrackingSystem@gmail.com',hours:''};

(function(){
  var $=function(i){return document.getElementById(i)};
  var store={get:function(k){try{return localStorage.getItem(k)}catch(e){return null}},set:function(k,v){try{localStorage.setItem(k,v)}catch(e){}}};
  var session=function(v){try{sessionStorage.setItem('sr_user',JSON.stringify(v))}catch(e){}};

  /* ---------- language ---------- */
  var T={
  en:{sub:'GPS Bus Tracking System',signup_nav:'Sign up',signin_btn:'Sign in',pending:'Your account is waiting for approval from the transport office.',signin_nav:'Sign in',eyebrow:'Precision tracking · Assured safety · Seamless transit',
    h1:'Every college bus, <em>tracked in real time.</em>',
    lead:'Follow every journey as it unfolds, with precise live positions, dependable arrival forecasts and immediate safety alerts that keep students, families and the transport office assured.',
    p1t:'Live Fleet Tracking',p1d:'Every bus followed along its route, mile by mile.',p2t:'Instant Safety Alerts',p2d:'Emergency and speed alerts delivered the moment they occur.',p3t:'Secure Access',p3d:'Credentials issued solely by the transport office.',
    card_t:'Sign in',card_s:'Please enter the credentials issued by your transport office to continue.',r_student:'Student / Parent',r_driver:'Driver',r_admin:'Admin',
    l_user:'Username',l_pass:'Password',ph_user:'Your username',ph_pass:'Your password',show:'Show',hide:'Hide',caps:'Caps Lock is on',keep:'Keep me signed in',assist:'Need assistance?',
    note:'New here? Choose Sign up. Every request is reviewed by the transport office; once it is approved, your username and password are sent to your mobile number and email.',
    about:'About the project',fyp:'Final Year Project',cont:'Continue',
    signinas:'Sign in as',empty:'Please enter both your username and password.',bad:'The username or password is incorrect. Please verify the details issued by the transport office.',
    welcome:'Welcome',opening:'Preparing your dashboard…',
    h_t:'Need assistance?',h_s:'We are glad to help you reach your account.',h_a:'How to get access',s1t:'Submit your details',s1d:'Your name, department, contact number and CNIC, to the transport office.',s2t:'Await approval',s2d:'The transport office reviews and approves your request.',s3t:'Receive your credentials',s3d:'Your username and password are issued to you personally.',
    fp_q:'Forgotten your password?',fp_d:'Please contact the transport office, who will gladly reset it for you.',fp_btn:'Request a reset',h_c:'Contact the transport office',tel:'Telephone',email:'Email',hours:'Office hours',copy:'Copy',copied:'Copied',nocontact:'Contact details will be shared by the transport office.',
    rs_t:'Request a password reset',rs_p:'Registered phone number',rs_b:'Send request',back:'Back',rs_err:'Please enter your username and registered phone number.',rs_phone:'Please enter a valid mobile number: +92 followed by 10 digits beginning with 3, for example +923460602252.',rs_ok:'Your request has been noted. The transport office will contact you on your registered number.'},
  ur:{sub:'جی پی ایس بس ٹریکنگ سسٹم',signup_nav:'سائن اَپ',signin_btn:'سائن اِن',pending:'آپ کا اکاؤنٹ ٹرانسپورٹ آفس کی منظوری کا منتظر ہے۔',signin_nav:'سائن اِن',eyebrow:'درست ٹریکنگ · یقینی حفاظت · آسان سفر',
    h1:'ہر کالج بس، <em>حقیقی وقت میں ٹریک۔</em>',
    lead:'ہر سفر کو لمحہ بہ لمحہ دیکھیں: بس کی درست لائیو لوکیشن، قابلِ اعتماد آمد کا وقت اور فوری حفاظتی الرٹس، جو طلبہ، والدین اور ٹرانسپورٹ آفس کو مطمئن رکھتے ہیں۔',
    p1t:'لائیو فلیٹ ٹریکنگ',p1d:'ہر بس اپنے روٹ پر، میل بہ میل۔',p2t:'فوری حفاظتی الرٹس',p2d:'ایمرجنسی اور رفتار کے الرٹس اسی لمحے موصول ہوتے ہیں۔',p3t:'محفوظ رسائی',p3d:'لاگ اِن تفصیلات صرف ٹرانسپورٹ آفس جاری کرتا ہے۔',
    card_t:'سائن اِن',card_s:'جاری رکھنے کے لیے ٹرانسپورٹ آفس کی جاری کردہ لاگ اِن تفصیلات درج کریں۔',r_student:'طالب علم / والدین',r_driver:'ڈرائیور',r_admin:'ایڈمن',
    l_user:'یوزر نیم',l_pass:'پاس ورڈ',ph_user:'آپ کا یوزر نیم',ph_pass:'آپ کا پاس ورڈ',show:'دکھائیں',hide:'چھپائیں',caps:'کیپس لاک آن ہے',keep:'مجھے سائن اِن رکھیں',assist:'مدد درکار ہے؟',
    note:'نئے صارف سائن اَپ کریں۔ ہر درخواست کا جائزہ ٹرانسپورٹ آفس لیتا ہے؛ منظوری کے بعد آپ کا یوزر نیم اور پاس ورڈ آپ کے موبائل نمبر اور ای میل پر بھیج دیا جاتا ہے۔',
    about:'پراجیکٹ کے بارے میں',fyp:'فائنل ایئر پراجیکٹ',cont:'جاری رکھیں',
    signinas:'سائن اِن بطور',empty:'براہِ کرم یوزر نیم اور پاس ورڈ دونوں درج کریں۔',bad:'یوزر نیم یا پاس ورڈ درست نہیں۔ براہِ کرم ٹرانسپورٹ آفس کی جاری کردہ تفصیلات چیک کریں۔',
    welcome:'خوش آمدید',opening:'آپ کا ڈیش بورڈ تیار ہو رہا ہے…',
    h_t:'مدد درکار ہے؟',h_s:'آپ کے اکاؤنٹ تک رسائی میں مدد کرکے ہمیں خوشی ہوگی۔',h_a:'رسائی کیسے حاصل کریں',s1t:'اپنی تفصیلات جمع کرائیں',s1d:'اپنا نام، شعبہ، رابطہ نمبر اور شناختی کارڈ نمبر ٹرانسپورٹ آفس میں دیں۔',s2t:'منظوری کا انتظار کریں',s2d:'ٹرانسپورٹ آفس آپ کی درخواست کا جائزہ لے کر منظوری دیتا ہے۔',s3t:'اپنی لاگ اِن تفصیلات وصول کریں',s3d:'آپ کا یوزر نیم اور پاس ورڈ آپ کو ذاتی طور پر دیا جاتا ہے۔',
    fp_q:'پاس ورڈ بھول گئے؟',fp_d:'براہِ کرم ٹرانسپورٹ آفس سے رابطہ کریں، وہ اسے ری سیٹ کر دیں گے۔',fp_btn:'ری سیٹ کی درخواست دیں',h_c:'ٹرانسپورٹ آفس سے رابطہ کریں',tel:'ٹیلی فون',email:'ای میل',hours:'دفتری اوقات',copy:'کاپی',copied:'کاپی ہو گیا',nocontact:'رابطے کی تفصیلات ٹرانسپورٹ آفس فراہم کرے گا۔',
    rs_t:'پاس ورڈ ری سیٹ کی درخواست',rs_p:'رجسٹرڈ فون نمبر',rs_b:'درخواست بھیجیں',back:'واپس',rs_err:'براہِ کرم یوزر نیم اور رجسٹرڈ فون نمبر درج کریں۔',rs_phone:'براہِ کرم درست موبائل نمبر +923XXXXXXXXX کی صورت میں درج کریں۔',rs_ok:'آپ کی درخواست نوٹ کر لی گئی ہے۔ ٹرانسپورٹ آفس آپ کے رجسٹرڈ نمبر پر رابطہ کرے گا۔'}};
  var lang='en';
  var t=function(k){return T[lang][k]};
  var go=$('go'),goT=$('goT'),m=$('m'),u=$('u'),p=$('p'),form=$('f'),card=$('signin');

  function applyLang(l){
    lang=l;var d=document.documentElement;d.lang=l;d.dir=l==='ur'?'rtl':'ltr';
    document.querySelectorAll('[data-i18n]').forEach(function(e){e.innerHTML=T[l][e.getAttribute('data-i18n')]});
    document.querySelectorAll('[data-i18n-ph]').forEach(function(e){e.placeholder=T[l][e.getAttribute('data-i18n-ph')]});
    document.querySelectorAll('.lang button').forEach(function(b){b.setAttribute('aria-pressed',b.dataset.lang===l)});
    $('eye').textContent=p.type==='password'?t('show'):t('hide');
    goT.textContent=t('signin_btn');
    m.textContent='';m.className='msg';renderContact();store.set('sr_lang',l)}
  document.querySelectorAll('.lang button').forEach(function(b){b.addEventListener('click',function(){applyLang(b.dataset.lang)})});

  /* ---------- sign in ---------- */
  $('eye').addEventListener('click',function(){var s=p.type==='password';p.type=s?'text':'password';this.textContent=s?t('hide'):t('show');this.setAttribute('aria-pressed',s)});
  function capsCheck(e){if(e.getModifierState)$('caps').hidden=!e.getModifierState('CapsLock')}
  p.addEventListener('keydown',capsCheck);p.addEventListener('keyup',capsCheck);p.addEventListener('blur',function(){$('caps').hidden=true});
  [u,p].forEach(function(i){i.addEventListener('input',function(){i.classList.remove('bad')})});
  function fail(msg,els){m.className='msg err';m.textContent=msg;els.forEach(function(i){i.classList.add('bad')});
    card.classList.remove('shake');void card.offsetWidth;card.classList.add('shake')}
  form.addEventListener('submit',function(e){
    e.preventDefault();m.textContent='';
    var bad=[];if(!u.value.trim())bad.push(u);if(!p.value)bad.push(p);
    if(bad.length){fail(t('empty'),bad);return}
    go.classList.add('busy');go.disabled=true;
    SRF.signIn(u.value.trim(),p.value,$('rem').checked).then(function(r){
      go.classList.remove('busy');go.disabled=false;m.className='msg ok';session({role:r.role,user:r.name});
      var w=$('welcome');$('wT').textContent=t('welcome')+', '+r.name;$('wS').textContent=t('opening');$('wGo').href=r.href;w.hidden=false;
      setTimeout(function(){document.body.classList.add('leaving');setTimeout(function(){location.href=r.href},220)},1900);
    }).catch(function(e){go.classList.remove('busy');go.disabled=false;fail(e&&e.pending?t('pending'):e&&e.declined?'Your request was not approved. Please contact the transport office.':e&&e.offline?'The site is not connected to its server yet. Please contact the transport office.':t('bad'),[u,p])});
  });

  /* ---------- assistance panel ---------- */
  var dlg=$('helpDlg'),box=$('contact');
  var ICON={tel:'<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',email:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',hours:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'};
  function renderContact(){
    var rows=[['tel',CONTACT.phone,'tel:'+String(CONTACT.phone).replace(/\s/g,'')],['email',CONTACT.email,'mailto:'+CONTACT.email],['hours',CONTACT.hours,'']].filter(function(r){return r[1]});
    box.innerHTML='';
    if(!rows.length){box.innerHTML='<p class="none">'+t('nocontact')+'</p>';return}
    rows.forEach(function(r){
      var el=document.createElement('div');el.className='ct';
      el.innerHTML='<span class="ci"><svg viewBox="0 0 24 24" aria-hidden="true">'+ICON[r[0]]+'</svg></span><div><small>'+t(r[0])+'</small>'+(r[2]?'<a href="'+r[2]+'"></a>':'<strong></strong>')+'</div>'+(r[2]?'<button type="button" class="cp">'+t('copy')+'</button>':'');
      el.querySelector('a,strong').textContent=r[1];
      var b=el.querySelector('.cp');
      if(b)b.addEventListener('click',function(){
        var done=function(s){b.textContent=s;setTimeout(function(){b.textContent=t('copy')},1600)};
        try{navigator.clipboard.writeText(r[1]).then(function(){done(t('copied'))},function(){done('…')})}catch(x){done('…')}});
      box.appendChild(el)})}
  function view(v){$('helpView').hidden=v!=='help';$('resetView').hidden=v!=='reset'}
  $('helpBtn').addEventListener('click',function(){view('help');dlg.showModal()});
  $('helpX').addEventListener('click',function(){dlg.close()});
  dlg.addEventListener('click',function(e){if(e.target===dlg)dlg.close()});
  $('resetOpen').addEventListener('click',function(){view('reset');$('rm').textContent='';$('ru').focus()});
  $('resetBack').addEventListener('click',function(){view('help')});
  $('rf').addEventListener('submit',function(e){
    e.preventDefault();var rm=$('rm');
    if(!$('ru').value.trim()||!$('rp').value){rm.className='msg err';rm.textContent=t('rs_err');return}
    if(!/^3\d{9}$/.test($('rp').value)){rm.className='msg err';rm.textContent=t('rs_phone');$('rp').classList.add('bad');return}
    if(SRF.live)SRF.add('alerts',{type:'reset',who:$('ru').value.trim().slice(0,40),phone:'+92'+$('rp').value.trim(),at:Date.now()}).catch(function(){});else try{var a=JSON.parse(localStorage.getItem('sr_alerts')||'[]');a.unshift({type:'reset',who:$('ru').value.trim(),phone:'+92'+$('rp').value.trim(),at:Date.now()});localStorage.setItem('sr_alerts',JSON.stringify(a.slice(0,50)))}catch(x){}
    rm.className='msg ok';rm.textContent=t('rs_ok');$('rf').reset()});

  document.addEventListener('click',function(e){var a=e.target.closest('a[href]');if(!a||a.target||e.defaultPrevented)return;var h=a.getAttribute('href');
    if(!h||h.charAt(0)==='#'||/^(https?:|mailto:|tel:)/.test(h)||(window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches))return;
    e.preventDefault();document.body.classList.add('leaving');setTimeout(function(){location.href=h},220)});
  window.addEventListener('pageshow',function(){document.body.classList.remove('leaving')});
  var saved=store.get('sr_lang');applyLang(saved==='ur'?'ur':'en');
})();

(function(){
  var rp=document.getElementById('rp');if(!rp)return;
  /* the +92 prefix is fixed; the user types the 10 digits that follow, e.g. 3460602252 */
  rp.addEventListener('input',function(){
    var d=rp.value.replace(/\D/g,'');
    if(d.indexOf('92')===0&&d.length>10)d=d.slice(2);
    if(d.charAt(0)==='0')d=d.slice(1);
    rp.value=d.slice(0,10);rp.classList.remove('bad')});
})();