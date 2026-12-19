import {planReveal} from './reveal.mjs';
import {setupWalkthrough} from './walkthrough.mjs';
import {emboss, recognize, cropView, validate, PITCH_X, PITCH_Y, MAX} from './recognition.mjs';
const $=id=>document.getElementById(id);
const input=$('sample'), canvas=$('paper'), visual=$('visual'), steps=[...document.querySelectorAll('[data-step]')];
const initial=input.defaultValue;
const reduce=$('reduce');
const motion=matchMedia('(prefers-reduced-motion: reduce)');
const reduced=()=>motion.matches||reduce.checked;
function syncMotion(){
  reduce.checked=motion.matches || reduce.checked;
  reduce.disabled=motion.matches;
  document.body.classList.toggle('reduce-motion',reduced());
}
syncMotion();
const refreshWalkthrough=setupWalkthrough($('modes'),reduced);
let page=null, data=null, relief=null, rendererRequested=false;
let stage=0, timer=0, playing=false, visible=false, committed=false, wasPlaying=false;
const readers={
  document:{
    steps:['Orient','Heatmap','Fit grid','Decode','Output'],
    captions:['Straighten the page.', 'Find likely dots in each tile.', 'Align the dots in rows.', 'Read each six-dot cell.', 'Turn the cells into text.']
  },
  signs:{
    steps:['Scene','Locate','Crop','Cells','Output'],
    captions:['Frame the whole sign.', 'Locate the Braille.', 'Isolate the raised dots.', 'Combine two cell readings.', 'Turn the cells into text.']
  }
};
let mode='document';
function selectReader(next) {
  if(!Object.hasOwn(readers,next)) return;
  const changed=mode!==next;
  mode=next;
  visual.dataset.mode=mode;
  steps.forEach((button,i)=>button.querySelector('.step-label').textContent=readers[mode].steps[i]);
  if(changed) previousDots.clear();
  update();
  if(page) $('announce').textContent=(mode==='document'?'Document':'Signs')+' reader. '+(reduced()?'Decoded text. '+data.text:$('caption').textContent);
}
const durations=[1850,1900,1950,2100];
const svgNS='http://www.w3.org/2000/svg';
function svg(name,attrs,parent) {
  const shape=document.createElementNS(svgNS,name);
  for (const [k,v] of Object.entries(attrs)) shape.setAttribute(k,v);
  parent.append(shape);
  return shape;
}
let previousDots=new Set(), plan=null;
// The fallback is a static, labeled 2D diagram. Only the WebGL renderer
// animates the physical relief. Neither renderer changes the decoded cells.
function finishDots(){
  plan=null;
  relief?.finish();
}
function startDots(){
  if(!page || !plan || plan.start!==null || !visible || document.hidden) return;
  if(!relief) {plan=null;return;}
  plan.start=performance.now();
  relief.render(page,plan);
}
function raiseDots(replay=false){
  plan=reduced()?null:{...planReveal(page,replay?undefined:previousDots),start:null};
  previousDots=new Set(page.dots.map(d=>d.id));
  if(plan) startDots();
  else relief?.render(page);
}
function displaySurface() {
  // Retain matching fallback circles across edits.
  const radius=page.layout.step*.409;
  const shades=$('shade'),caps=$('caps');
  for(const g of [shades,caps]) while(g.childElementCount>page.dots.length) g.lastElementChild.remove();
  for(const [i,d] of page.dots.entries()) {
    const shadow=shades.children[i]||svg('circle',{fill:'url(#shadow)'},shades);
    const cap=caps.children[i]||svg('circle',{fill:'url(#dome)'},caps);
    cap.setAttribute('fill',mode==='signs'?'url(#metal)':'url(#dome)');
    for(const [shape,x,y,r] of [[shadow,d.x+radius*.12,d.y+radius*.14,radius*1.15],[cap,d.x,d.y,radius]]) {
      shape.setAttribute('cx',x); shape.setAttribute('cy',y); shape.setAttribute('r',r);
    }
  }
  const rings=$('ring-marks'),lines=$('grid-lines'),groups=$('cell-outlines');
  const tiles=$('tiles'),heat=$('heatmap'),crop=$('crop');
  for(const group of [rings,lines,groups,tiles,heat,crop]) group.replaceChildren();
  if(data.tiles) {
    for(const tile of data.tiles) {
      const {x,y,width,height}=tile;
      svg('rect',{x,y,width,height},tiles);
      for(const p of tile.peaks) svg('circle',{cx:p.x,cy:p.y,r:radius*1.94},heat);
    }
  } else {
    const {x,y,width,height}=data.region;
    svg('path',{'fill-rule':'evenodd',fill:'#001423',opacity:'.42',d:'M0 0H660V408H0Z M'+x+' '+y+'h'+width+'v'+height+'h-'+width+'Z'},crop);
    svg('rect',{x,y,width,height,rx:4,stroke:'#96eced','stroke-width':3.8},crop);
    const {zoom,offsetX,offsetY}=cropView(data);
    const mount=$('stack');
    mount.style.setProperty('--zoom',zoom);
    mount.style.setProperty('--offset-x',100*offsetX+'%');
    mount.style.setProperty('--offset-y',100*offsetY+'%');
  }
  for(const point of data.points) svg('circle',{cx:point.x,cy:point.y,r:radius*1.33,'stroke-width':Math.min(2.4,radius*.35)},rings);
  const x=data.grid.x, y=data.grid.y;
  const cols=Math.max(...data.cells.map(c=>c.length));
  const gx=(i=0)=>x.origin+x.step*i,gy=(i=0)=>y.origin+y.step*i;
  const edgeX=gx((cols-1)*PITCH_X+1.6), edgeY=gy((data.cells.length-1)*PITCH_Y+2.6);
  let axes='';
  for(let c=0;c<cols;c++) for(let i=0;i<2;i++) axes+='M'+gx(c*PITCH_X+i)+' '+gy(-.6)+'V'+edgeY;
  for(let r=0;r<data.cells.length;r++) for(let j=0;j<3;j++) axes+='M'+gx(-.6)+' '+gy(r*PITCH_Y+j)+'H'+edgeX;
  svg('path',{d:axes},lines);
  data.cells.forEach((row,r)=>row.forEach((mask,c)=>{
    const left=gx(c*PITCH_X-.66),top=gy(r*PITCH_Y-.66),w=x.step*2.32,h=y.step*3.32;
    svg('rect',{x:left,y:top,width:w,height:h,rx:w*.14,'stroke-width':Math.min(1.9,w*.075)},groups);
    // Resolve occupied / unoccupied positions from the actual decoded bitmask.
    for(let bit=0;bit<6;bit++) {
      const occupied=(mask & (1<<bit))!==0;
      svg('circle',{
        cx:gx(c*PITCH_X+Math.floor(bit/3)),cy:gy(r*PITCH_Y+bit%3),
        r:Math.min(x.step,y.step)*(occupied ? .31 : .15),
        class:occupied?'candidate occupied':'candidate'
      },groups);
    }
  }));
}

function cancelRun() {
  clearTimeout(timer);
  timer=0; playing=false; wasPlaying=false;
}
function playState() {
  $('play').querySelector('span').textContent=reduced()?(stage===4?'First step':'Next step'):playing?'Pause':stage===4?'Replay demo':committed?'Continue':'Play demo';
  const icon=$('play-icon');
  icon.setAttribute('d',playing?'M7 5h3v14H7zM14 5h3v14h-3z':stage===4?'M3 5v6h6M3.3 11a9 9 0 1 1 2.2 7':'M7 4l12 8-12 8Z');
  icon.setAttribute('fill',stage===4?'none':'currentColor');
  $('skip').textContent=stage===4?'View Braille':'Skip to output';
  if(stage===4) $('skip').setAttribute('aria-haspopup','dialog');
  else $('skip').removeAttribute('aria-haspopup');
}
function show(index,announce=true) {
  stage=index;
  visual.dataset.stage=index;
  steps.forEach((b,i)=>{
    b.setAttribute('aria-pressed',String(i===index));
    b.classList.toggle('past',i<index);
  });
  $('caption').textContent=readers[mode].captions[index];
  if(index!==0 && plan) finishDots();
  if(index===4) cancelRun();
  if(announce) $('announce').textContent=index===4?'Decoded text. '+data.text:steps[index].innerText.trim()+'. '+readers[mode].captions[index];
  playState();
}
function advance(ms=durations[stage]) {
  clearTimeout(timer);
  if(!page || stage===4) return;
  if(!visible || document.hidden) {wasPlaying=true; playing=false; playState();return;}
  // Let the last dot finish and hold the clean surface before adding markers.
  if(stage===0 && plan?.start!=null) ms=Math.max(ms,plan.start+plan.duration+470-performance.now());
  playing=true;
  playState();
  timer=setTimeout(()=>{
    show(stage+1);
    if(stage!==4) advance();
  },ms);
}
function choose(index) {
  if(!page) return;
  cancelRun(); committed=true;
  if(index===0) raiseDots(true);
  show(index);
}
function update(auto=true) {
  cancelRun();
  committed=false;
  const value=input.value, error=validate(value);
  $('counter').textContent=Array.from(value.slice(0,MAX+2)).length>MAX?'Over limit':Array.from(value).length+' / '+MAX;
  $('message').textContent=error;
  $('message').classList.toggle('invalid',!!error && !!value.length);
  input.setAttribute('aria-invalid',String(!!error && !!value.trim()));
  const controls=[...steps,$('play'),$('skip')];
  for(const control of controls) control.disabled=!!error;
  if(error) {
    finishDots();
    previousDots.clear();data=page=null;
    $('result').classList.remove('long');
    visual.dataset.stage='-1';
    stage=0;
    for(const id of ['tiles','heatmap','crop','legend','caps','shade','cell-outlines','grid-lines','ring-marks','raw','printed','decoded','announce']) $(id).replaceChildren();
    $('caption').textContent='Waiting for a sample.';
    relief?.render({dots:[],layout:{step:1},mode});
    for(const b of steps){b.setAttribute('aria-pressed','false');b.classList.remove('past');}
    playState();return;
  }
  page=emboss(value,mode);
  const legend=$('legend');
  legend.textContent=mode==='signs' ? value.replace(/\s+/g,' ').trim() : '';
  legend.setAttribute('font-size',Math.min(72,810/Math.max(1,legend.textContent.length)));
  legend.removeAttribute('textLength');
  if(mode==='signs' && legend.getComputedTextLength()>510) {
    legend.setAttribute('textLength',510);
    legend.setAttribute('lengthAdjust','spacingAndGlyphs');
  }
  data=recognize(page);
  $('printed').textContent=$('decoded').textContent=data.text;
  $('result').classList.toggle('long',data.text.length>17||data.text.includes('\n'));
  $('raw').textContent=data.raw;
  displaySurface();
  raiseDots();
  show(reduced()?4:0,false);
  if(auto && !reduced()) advance();
  if(reduced()) {
    $('announce').textContent='Decoded text. '+data.text;
    $('render-note').textContent='Reduced motion is on. Choose any step to inspect it.';
  }
}
function useFallback(note='This device is showing the flat illustration.') {
  $('render-note').textContent=note;
  canvas.parentElement.classList.remove('webgl');
  canvas.parentElement.classList.add('diagram');
  relief?.dispose();relief=null;
}
async function requestRenderer() {
  if(reduced() || !visible || document.hidden || rendererRequested) return;
  rendererRequested=true;
  try {
    const gl=canvas.getContext('webgl2',{alpha:false,antialias:true,powerPreference:'low-power'});
    if(!gl || gl.isContextLost()) {useFallback('WebGL is unavailable. The static 2D diagram shows the same steps.');return;}
    const {createRelief}=await import('./renderer.mjs');
    if(reduced() || gl.isContextLost()) {rendererRequested=false;return;}
    relief=createRelief(canvas,gl);
    // Resolve the initial surface before the first visible reveal.
    if(page && (!plan || plan.start!==null)) relief.render(page,plan);
    canvas.parentElement.classList.remove('diagram');
    canvas.parentElement.classList.add('webgl');
    $('render-note').textContent='The page uses a local Three.js scene for the raised dots.';
    relief.setHidden(!visible||document.hidden);
  } catch {
    useFallback('3D rendering could not start. The static 2D diagram shows the same steps.');
  }
}
function availability(){
  const blocked=!visible||document.hidden;
  relief?.setHidden(blocked);
  if(blocked) {
    if(plan?.start!=null) finishDots();
    if(playing) {cancelRun();wasPlaying=true;playState();}
  } else {
    const begin=()=>{
      if(!visible || document.hidden) return;
      startDots();
      if(wasPlaying){wasPlaying=false;advance();}
    };
    // Warm the first WebGL frame before starting the clock. A slow module
    // download must still let the static diagram advance on its own.
    if(!rendererRequested && !reduced()) {
      const fallback=setTimeout(begin,450);
      requestRenderer().then(()=>{clearTimeout(fallback);begin();});
    } else begin();
  }
}
const visibility=new IntersectionObserver(entries=>{
  visible=entries[entries.length-1].isIntersecting;
  availability();
});
visibility.observe($('scene'));
document.addEventListener('visibilitychange',availability);
canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();useFallback();});
canvas.addEventListener('webglcontextrestored',()=>{rendererRequested=false;requestRenderer();});
window.addEventListener('pagehide',()=>{cancelRun();finishDots();useFallback();visibility.disconnect();});
window.addEventListener('pageshow',event=>{if(event.persisted){rendererRequested=false;visibility.observe($('scene'));}});
function applyMotion(){
  syncMotion();
  refreshWalkthrough();
  if(reduced()) {useFallback('Reduced motion is on. Choose any step to inspect it.');if(page) choose(4);}
  else {rendererRequested=false;requestRenderer();}
  playState();
}
motion.addEventListener('change',()=>{reduce.checked=motion.matches;applyMotion();});
reduce.addEventListener('change',applyMotion);
input.addEventListener('input',event=>{if(!event.isComposing) update();});
input.addEventListener('compositionend',()=>update());
$('reset').addEventListener('click',()=>{previousDots.clear();input.value=initial;update();input.focus({preventScroll:true});});
for(const button of steps) button.addEventListener('click',()=>choose(+button.dataset.step));
$('play').addEventListener('click',()=>{
  if(!page) return;
  if(reduced()) {choose((stage+1)%5);return;}
  if(playing) {cancelRun();committed=true;finishDots();playState();return;}
  if(stage===4 || !committed) choose(0);
  advance();
});
$('skip').addEventListener('click',()=>{
  if(!page) return;
  if(stage!==4) choose(4);
  else $('transcript').showModal();
});
for(const radio of document.querySelectorAll('input[name=reader]')){
  radio.addEventListener('change',()=>{if(radio.checked) selectReader(radio.value);});
}
selectReader($('signs').checked?'signs':'document');
