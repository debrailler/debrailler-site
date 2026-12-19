import {planReveal, rise} from './dist/reveal.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {emboss, recognize, fitGrid, decode, validate, encode, cropView, PITCH_X, PITCH_Y} from './dist/recognition.mjs';
const cases = [
  ['Hello, world!', '⠠⠓⠑⠇⠇⠕⠂⠀⠺⠕⠗⠇⠙⠖'],
  ['Room 204!', '⠠⠗⠕⠕⠍⠀⠼⠃⠚⠙⠖'],
  ['Debrailler','⠠⠙⠑⠃⠗⠁⠊⠇⠇⠑⠗'],
  ['1234567890','⠼⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚'],
  ['aA\n1a','⠁⠠⠁\n⠼⠁⠰⠁'],
  ['1.23','⠼⠁⠲⠃⠉'],
  [".,;:!?'-", "⠲⠂⠆⠒⠖⠦⠄⠤"],
  ['  x\n\n ', '⠀⠀⠭\n\n⠀'],
  ['abcdefghijklmnopqrstuvwxyz', '⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚⠅⠇⠍⠝⠕⠏⠟⠗⠎⠞⠥⠧⠺⠭⠽⠵']
];
for (const [sample,raw] of cases) {
  const result=recognize(emboss(sample));
  const sign=recognize(emboss(sample,'signs'));
  assert.equal(sign.raw,raw);
  assert.equal(sign.text,sample);
  assert.equal(result.tiles.length,6);
  assert.ok(result.outline && !result.region);
  assert.ok(sign.region && !sign.tiles);
  assert.equal(result.raw,raw);
  assert.equal(result.text,sample);
}
for (const invalid of ['', ' ', '\n\n\n\ns', 'abc🌿', 'あ','ç','a'.repeat(49),'<script>','x\ty']) assert.ok(validate(invalid));
for (const input of ['T'.repeat(48),'0a'.repeat(24),'A\nB\nC\nD','a','...','3.5a','5,000-1.6','1 2','123abc','?','A B c 2.5a\n\nX','Hello','HI!','1..A3',' \nfoo\n  bar\n ']) assert.equal(recognize(emboss(input)).text,input);
// Verify a changed measurement changes the decoded output, even for identical layout.
const b = emboss('b');
const signB=emboss('b','signs');
const changed=recognize(signB).points.slice(0,1);
assert.equal(decode(changed,fitGrid(changed,signB.layout),signB.layout.rows).text,'a');
assert.throws(()=>emboss('a','packaging'));
const one = recognize(b).points.slice(0,1);
assert.equal(decode(one,fitGrid(one,b.layout),b.layout.rows).text,'a');
function checkCrop(result) {
  const {zoom,offsetX,offsetY}=cropView(result);
  const {x,y}=result.grid;
  result.cells.forEach((row,r)=>row.forEach((mask,c)=>{
    for(const dx of [-.66,1.66]) for(const dy of [-.66,2.66]){
      const sx=(x.origin+x.step*(c*PITCH_X+dx)-330)*zoom+offsetX*660;
      const sy=(y.origin+y.step*(r*PITCH_Y+dy)-204)*zoom+offsetY*408;
      assert.ok(Math.abs(sx)<310 && Math.abs(sy)<155);
    }
  }));
}
for(const sample of ['a','a              ','            b','   a\n  b\n      ','\n\n\nA','X'.repeat(48)]) {
  checkCrop(recognize(emboss(sample,'signs')));
}
let seed=89;
const random = n=>(seed=(1664525*seed+1013904223)>>>0)%n;
const chars = "abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ 1234567890.,;:!?'-\n";
let tested=0;
for(let i=0;i<12000;i++) {
  const s=Array.from({length:1+random(48)},()=>chars[random(chars.length)]).join('');
  if (validate(s)) continue;
  for(const mode of ['document','signs']){
  const page=emboss(s,mode);
  for (const {x,y} of page.dots) {
    assert.ok(x>0 && x<660 && y>0 && y<408);
  }
  const r=recognize(page);
  if(mode==='signs') {
    checkCrop(r);
    assert.equal(r.crop.length,page.dots.length);
    assert.ok(r.points.every(p=>p.x>r.region.x&&p.x<r.region.x+r.region.width&&p.y>r.region.y&&p.y<r.region.y+r.region.height));
  } else assert.equal(r.tiles.reduce((n,t)=>n+t.peaks.length,0),page.dots.length);
  assert.equal(r.text,s);
  const expected=s.split('\n').map(l=>encode(l).flat().map(x=>String.fromCodePoint(0x2800+x)).join('')).join('\n');
  assert.equal(r.raw,expected);
  tested++;
  }
}
console.log('Passed exact Braille fixtures, invalid input, geometry mutation and '+tested+' random round trips.');

// The two renderers share an onset schedule, separate from recognition.
for(const mode of ['document','signs']){
  for(const text of ['Hello, world!','Room 204!','Y'.repeat(48)]){
    const page=emboss(text,mode);
    const before=structuredClone(page);
    const plan=planReveal(page);
    const starts=[...new Set(plan.delays)].sort((a,b)=>a-b);
    const order=page.dots.map((d,i)=>({...d,delay:plan.delays[i]})).sort((a,b)=>a.delay-b.delay);
    assert.deepEqual(plan,planReveal(page));
    assert.deepEqual(page,before);
    assert.equal(recognize(page).text,text);
    assert.equal(starts[0],0);
    assert.equal(plan.duration,starts.at(-1)+rise);
    assert.ok(starts.slice(1).every((t,i)=>t-starts[i]>=59.99));
    assert.ok(plan.duration<=3920);
    assert.equal(starts.length,Math.min(page.dots.length,61));
    assert.ok(starts.every(t=>plan.delays.filter(d=>d===t).length<=5));
    assert.ok(order.some((dot,i)=>i>0 && dot.x<order[i-1].x));
    assert.ok(order.some((dot,i)=>i>0 && dot.x>order[i-1].x));
    const retained=new Set(page.dots.slice(1).map(dot=>dot.id));
    const changed=planReveal(page,retained);
    assert.deepEqual(changed.delays, page.dots.map((_,i)=>i===0 ? 0 : -1));
    assert.equal(planReveal(page,new Set(page.dots.map(d=>d.id))).duration,0);
  }
}
console.log('Checked shuffled dot schedules, stable layouts, retained dots and the dense-input duration cap.');

// Check the static preview without fetching the linked research or any fixtures.
const html=readFileSync(new URL('./dist/index.html',import.meta.url),'utf8');
// The preview CTA breaks up the two tables in both visual and reading order.
const sections=[...html.matchAll(/<section ([^>]+)>/g)].map(m=>
  m[1].match(/(?:id|aria-label(?:ledby)?)="([^"]+)"/)[1]);
assert.deepEqual(sections,['demo','Privacy and source code','modes','languages','store-title','comparison']);
const table=html.match(/<table class="scores"[^>]*>([\s\S]*?)<\/table>/)[1];
const plain=s=>s.replaceAll('<span class="sr">Higher rate in this pair. </span>','').replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
const headers=[...table.matchAll(/<th [^>]*scope="col"[^>]*>(.*?)<\/th>/g)].map(m=>plain(m[1]));
assert.deepEqual(headers,['Benchmark','Reader · parameters','Reads under 2% ↑','Reads under 5% ↑']);
assert.equal(plain(table.match(/<caption>(.*?)<\/caption>/)[1]),'Blank or failed reads miss both cutoffs. For the 29 NSCR English samples, both readers got the same crops because BrailleQwen is designed to read cropped Braille, not locate it in a scene. See the benchmark notes for dataset overlap and how we scored each test.');
const groups=[...table.matchAll(/<tbody[^>]*>([\s\S]*?)<\/tbody>/g)];
assert.deepEqual(groups.map(group=>plain(group[1].match(/<th [^>]*scope="rowgroup"[^>]*>(.*?)<\/th>/)[1])),[
  'Documents · Angelina · cells','Signs · NSCR full photos · cells',
  'Signs · NSCR English crops · text','BrailleBench Grade 1 · English text'
]);
const previewRows=groups.flatMap(group=>[...group[1].matchAll(/<tr [^>]*>([\s\S]*?)<\/tr>/g)]
  .map(row=>plain(row[1].replace(/<th [^>]*scope="rowgroup"[^>]*>.*?<\/th>/,''))));
const samples=[
  ['Debrailler v4 · 7.83M',30,38,50],['brailletools · 5.22M',20,30,50],
  ['Debrailler v4 · 25.62M',65,67,112],['DotNeuralNet YOLOv8m · 25.91M',18,18,112],
  ['Debrailler v4 · 16.74M',27,27,29],['BrailleQwen-2B · 2.21B',29,29,29],
  ['Debrailler v4 · 25.62M',123,128,215],['BrailleQwen-2B · 2.21B',190,194,215]
];
assert.deepEqual(previewRows,samples.map(([label,low,high,total])=>{
  const score=n=>(n===total?'100':(100*n/total).toFixed(1))+'% ('+n+'/'+total+')';
  return [label,score(low),score(high)].join(' ');
}));
assert.match(html,/<button [^>]*disabled[^>]*aria-describedby="store-status"/);
assert.match(html,/id="store-status">Preview only</);
assert.doesNotMatch(html,/apps\.apple\.com|Grade 2|v3\.5|15\.16%|2\.28%/);
console.log('Verified benchmark labels, eight rows, sixteen cutoff scores, caption and disabled store preview.');

// Compare the sizes in each benchmark independently of its accuracy results.
function parameters(label) {
  const [,digits,unit]=label.match(/([\d.]+)([MB])$/);
  return Math.round(Number(digits)*(unit==='B' ? 1e9 : 1e6));
}
assert.equal(parameters('1.00B'),parameters('1000M'));
for (const [index,group] of groups.entries()) {
  const readers=[...group[1].matchAll(/<th [^>]*scope="row"[^>]*>(.*?)<\/th>/g)].map(m=>m[1]);
  const expected=samples.slice(2*index,2*index+2).map(row=>row[0]);
  assert.deepEqual(readers.map(plain),expected);
  for (const [row,markup] of readers.entries()) {
    const size=expected[row].split(' · ')[1];
    const smaller=parameters(size)<parameters(expected[1-row]);
    const highlights=[...markup.matchAll(/<strong class="smaller">(.*?)<\/strong>/g)].map(m=>m[1]);
    assert.deepEqual(highlights,smaller?[size]:[]);
    assert.doesNotMatch(markup,/class="(?:check|higher|other-higher)"/);
  }
}
assert.equal((table.match(/class="smaller"/g)||[]).length,4);
assert.match(table,/id="reader" [^>]*aria-label="Reader · parameters\. Bold indicates fewer parameters in this pair\."/);
assert.match(html,/<td lang="ru"><span>трамвай<\/span><\/td>/);
assert.match(html,/<td lang="zh-Latn-pinyin"><span>nǐhǎo<\/span><\/td>/);
assert.match(html,/Tap the suggestion to switch for this scan\./);
console.log('Checked parameter counts in millions and billions, the four smaller models and translation examples.');

// Compare the two readers at each threshold, independently and without rounding.
// A tie has no single winner, so neither value gets a check.
function winners([a,b],[c,d]) { return [a*d>c*b, c*b>a*d]; }
assert.deepEqual(winners([1,2],[2,4]),[false,false]);
for (const [index,group] of groups.entries()) {
  const [a,b]=samples.slice(index*2,index*2+2);
  const cells=[...group[1].matchAll(/<td [^>]*>[\s\S]*?<\/td>/g)].map(m=>m[0]);
  assert.equal(cells.length,4);
  for (let col=0;col<2;col++) {
    const win=winners([a[col+1],a[3]],[b[col+1],b[3]]);
    for(const [row,expected] of win.entries()) {
      const cell=cells[row*2+col];
      const debrailler=[a,b][row][0].startsWith('Debrailler ');
      assert.equal(cell.includes('class="higher"'),expected && debrailler);
      assert.equal(cell.includes('class="check"'),expected && debrailler);
      assert.equal(cell.includes('aria-label="Higher rate in this pair"'),expected && debrailler);
      assert.equal(cell.includes('class="other-higher"'),expected && !debrailler);
      assert.equal(cell.includes('<span class="sr">Higher rate in this pair. </span>'),expected && !debrailler);
      assert.doesNotMatch(cell,/<strong|<b>/);
    }
  }
}
const story=html.match(/<section id="modes"[\s\S]*?<\/section>/)[0];
assert.equal((story.match(/class="flow-arrow"/g)||[]).length,4);
assert.equal((story.match(/<img /g)||[]).length,6);
assert.match(story,/id="cycle" aria-label="Pause walkthrough rotation"/);
assert.match(story,/project photo of a Braille exercise on a wooden table/);
assert.match(story,/Immanuel Giel, Wikimedia Commons \(CC0\)/);
for (const mode of ['signs','document']) {
  assert.ok(story.includes('aria-controls="walk-'+mode+'"'));
  const panel=story.split('id="walk-'+mode+'"')[1].split('</ol>')[0];
  assert.equal((panel.match(/<img /g)||[]).length,3);
  assert.equal((panel.match(/class="flow-arrow"/g)||[]).length,2);
}
assert.doesNotMatch(story,/illustrated sample|Library sign|library\.jpg|document\.webp/);
const store=html.match(/<section class="store"[\s\S]*?<\/section>/)[0];
assert.doesNotMatch(store,/<a |\bhref=|apple\.com||badge\.|data:/i);
assert.deepEqual([...store.matchAll(/<img [^>]*src="([^"]+)"/g)].map(m=>m[1]),['BrailleD.png']);
console.log('Verified pairwise highlights, tie handling, app sequence and preview-only store control.');

const { createHash }=await import('node:crypto');
// GitHub's original Invertocat is decorative, local and limited to GitHub buttons.
const logo=readFileSync(new URL('./dist/github-invertocat.svg',import.meta.url));
assert.equal(createHash('sha256').update(logo).digest('hex'),'b5e2f4b3f953f075de7016faa952d6ce3ec7492aa7b32408505ec25857962d89');
const links=[...html.matchAll(/<a class="github" href="([^"]+)"[^>]*>(.*?)<\/a>/g)];
const org='https://github.com/debrailler';
assert.deepEqual(links.map(m=>m[1]),[org,org,org+'/debrailler-research',org]);
assert.equal((html.match(/github-invertocat\.svg/g)||[]).length,links.length);
for (const [,href,content] of links) {
  assert.match(content,/<img src="github-invertocat\.svg" [^>]*alt="">/);
  assert.ok(plain(content).includes(href===org?'GitHub':'Research repo'));
  assert.match(content,/<span aria-hidden="true">↗<\/span>/);
}
assert.doesNotMatch(html,/<(?:img|script|link)\b[^>]*(?:href|src)="(?:https?:)?\/\//i);
console.log('Checked all four GitHub destinations, decorative Invertocat bytes and local page resources.');

const screens={
  "document-start.webp": "c96f705b3db9c48e7b5d9a12c9ca9005a764080c315ec6595e3513e20fc380c0",
  "document-review.webp": "bd5da0ab15b07295c2ae1f14f3ffc1ca5c6d2c5f6f4cd76f5d745529b0eeb1c1",
  "document-result.webp": "71b32df2369b1d83217227d3d22e19f26eae650512ae76edf5589f1e8c8edbc8",
  "sign-start.webp": "3acd6a062a669a48b95fc2ce1e2198bcc15b1b5285ce91f34dce4e646d2a291e",
  "sign-review.webp": "5f873d63a38b38c2e84eb3606a9add9bba88ad4ae7c5ad28336934ea5b431785",
  "sign-result.webp": "3c356a8bad6fdddc0e6e44f60cd65e2067312cb9407b68f72bda13973621abfc"
};
for (const [name,sha] of Object.entries(screens)) {
  assert.ok(story.includes('href="'+name+'"') && story.includes('src="'+name+'"'));
  const data=readFileSync(new URL('./dist/'+name,import.meta.url));
  assert.equal(createHash('sha256').update(data).digest('hex'),sha);
}
