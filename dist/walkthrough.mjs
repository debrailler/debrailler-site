// Keep both walkthroughs available without JavaScript. Enhancement overlays their
// natural heights and removes the inactive screens from the focus and reading order.
export function setupWalkthrough(root, reduced) {
  const panels = [...root.querySelectorAll('.walk')];
  const buttons = [...root.querySelectorAll('[data-walk]')];
  const toggle = root.querySelector('#cycle');
  const status = root.querySelector('#walk-status');
  let timer, active=0, visible=false, hover=false, paused=false;
  const delay=11000;
  const focused = () => root.contains(document.activeElement);
  function schedule(){
    clearTimeout(timer);
    const still=reduced();
    toggle.hidden=still;
    toggle.querySelector('span').textContent=paused?'Play':'Pause';
    toggle.setAttribute('aria-label',paused?'Play walkthrough rotation':'Pause walkthrough rotation');
    toggle.querySelector('path').setAttribute('d',paused?'M6 4 18 12 6 20Z':'M5 4h5v16H5zM14 4h5v16h-5z');
    if(still || !visible || document.hidden || paused || hover || focused()) return;
    timer=setTimeout(()=>{
      if(visible && !document.hidden && !paused && !hover && !focused() && !reduced()) select(1-active);
    },delay);
  }
  function select(index,manual=false) {
    if(active!==index) root.classList.add('switching');
    active=index;
    for(const [i,panel] of panels.entries()){
      panel.inert=i!==index;
      panel.setAttribute('aria-hidden',String(i!==index));
      buttons[i].setAttribute('aria-pressed',String(i===index));
    }
    if(manual) {
      paused=true;
      status.textContent=buttons[index].textContent+' walkthrough selected.';
    }
    schedule();
  }
  buttons.forEach((button,i)=>button.addEventListener('click',()=>select(i,true)));
  toggle.addEventListener('click',()=>{
    paused=!paused;
    status.textContent=paused?'Rotation paused.':'Rotation resumes when you leave these controls.';
    schedule();
  });
  root.addEventListener('focusin',schedule);
  root.addEventListener('focusout',()=>queueMicrotask(schedule));
  // A touch scroll suspends rotation only during contact. Manual choices
  // and Pause remain in effect until the user explicitly presses Play.
  root.addEventListener('pointerenter',()=>{hover=true;schedule();});
  for(const event of ['pointerleave','pointercancel']){
    root.addEventListener(event,()=>{hover=false;schedule();});
  }
  document.addEventListener('visibilitychange',schedule);
  const observer=new IntersectionObserver(entries=>{
    const last=entries[entries.length-1];
    visible=last.isIntersecting && last.intersectionRatio>=.2;
    schedule();
  },{threshold:[0,.2]});
  observer.observe(root.querySelector('.walkthroughs'));
  window.addEventListener('pagehide',()=>{clearTimeout(timer);observer.disconnect();});
  window.addEventListener('pageshow',event=>{if(event.persisted)observer.observe(root.querySelector('.walkthroughs'));});
  root.setAttribute('aria-roledescription','carousel');
  root.classList.add('rotating');
  root.querySelector('.walk-controls').hidden=false;
  select(0);
  return schedule;
}
