(() => {
  const group=document.querySelector('[data-mode-switcher]');
  let theme='day';
  try { theme=localStorage.getItem('xiaozhi-theme')==='night'?'night':'day'; } catch {}
  function sync() {
    const editing=document.body.classList.contains('edit-mode');
    document.body.classList.toggle('night-mode',theme==='night');
    group.dataset.mode=editing?'edit':theme;
    group.querySelectorAll('[data-theme]').forEach(button=>button.setAttribute('aria-pressed',String(!editing && button.dataset.theme===theme)));
    document.querySelector('meta[name="theme-color"]').content=editing||theme==='night'?'#191a1b':'#f6f6f6';
  }
  group.querySelectorAll('[data-theme]').forEach(button=>button.addEventListener('click',async()=>{
    if(document.body.classList.contains('edit-mode')) {
      if(!await window.archiveEditor?.complete()) return;
    }
    theme=button.dataset.theme;
    try {localStorage.setItem('xiaozhi-theme',theme);} catch {}
    sync();
  }));
  document.addEventListener('archive:mode',sync);
  sync();
})();
