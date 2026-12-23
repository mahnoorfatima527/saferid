/* Phone header: adds a hamburger button that opens the student and driver menu.
   Pages with a sidebar (admin) are skipped: they already have their own menu. */
(function(){
  var header=document.querySelector('header.top');
  if(!header||document.body.classList.contains('has-side'))return;
  var wrap=header.querySelector('.wrap'),who=header.querySelector('.who');
  if(!wrap||!who)return;

  var btn=document.createElement('button');
  btn.type='button';
  btn.className='mnu-btn';
  btn.setAttribute('aria-label','Open menu');
  btn.setAttribute('aria-expanded','false');
  btn.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/></svg>';
  wrap.insertBefore(btn,who);

  function setOpen(open){
    header.classList.toggle('mnu-open',open);
    btn.setAttribute('aria-expanded',open?'true':'false');
    btn.setAttribute('aria-label',open?'Close menu':'Open menu');
  }
  btn.addEventListener('click',function(){setOpen(!header.classList.contains('mnu-open'))});
  header.addEventListener('click',function(e){if(e.target.closest&&e.target.closest('a'))setOpen(false)});
  window.matchMedia('(min-width:761px)').addEventListener('change',function(e){if(e.matches)setOpen(false)});
})();