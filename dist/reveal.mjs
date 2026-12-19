// One timeline drives the two Three.js scenes. Dots retain their
// original indices for fitting and decoding. Only the order of their starts changes.
export const rise = 320;
const span = 3600, minInterval = 60, maxInterval = 96;
export function planReveal(page, previous = new Set()) {
  const delays = new Array(page.dots.length).fill(-1);
  const pool = [];
  let seed = page.mode === 'signs' ? 233 : 527;
  for (const [i,dot] of page.dots.entries()) {
    if (previous.has(dot.id)) continue;
    pool.push(i);
    for (const c of dot.id) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
  }
  // Seed by layout, so replaying a sample repeats its choreography.
  function pick() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * pool.length);
  }
  const batches = Math.min(pool.length, 1 + Math.floor(span / minInterval));
  const interval = Math.min(maxInterval, span / Math.max(1,batches-1));
  const total = pool.length;
  let prior, last = -1;
  for (let count=0; count<total; count++) {
    let j=pick();
    // Avoid following the previous dot across a cell or a row when possible.
    for(let attempt=0; prior && pool.length>1 && attempt<5; attempt++) {
      const candidate=page.dots[pool[j]];
      if(Math.hypot(candidate.x-prior.x,candidate.y-prior.y) >= page.layout.step*4) break;
      j=pick();
    }
    const i=pool[j];
    pool[j]=pool[pool.length-1];
    pool.pop();
    prior=page.dots[i];
    last=Math.floor(count*batches/total)*interval;
    delays[i]=last;
  }
  return {delays, interval, duration:last<0?0:last+rise};
}
