// English uncontracted subset. Bit positions 0…5 are dots 1…6.
// This is an explainer, not a UEB translator or a machine-learning model.
const letters = 'abcdefghijklmnopqrstuvwxyz';
const alphabet = [1,3,9,25,17,11,27,19,10,26,5,7,13,29,21,15,31,23,14,30,37,39,58,45,61,53];
const digits = '1234567890';
const signs = {' ':0, ',':2, ';':6, ':':18, '.':50, '!':22, '?':38, "'":4, '-':36};
const NUMBER = 60, LETTER = 48, CAPITAL = 32;
const byMask = new Map([...alphabet.map((m,i)=>[m,letters[i]]), ...Object.entries(signs).map(([c,m])=>[m,c])]);
export const MAX = 48;
export const supported = /^[a-zA-Z0-9 .,;:!?'\n-]*$/;
export function validate(text) {
  if (!text.length) return 'Type a few words.';
  if (text.length > MAX) return 'Use up to 48 characters.';
  if (text.split('\n').length > 4) return 'Use up to four lines.';
  if (!supported.test(text)) return "Use A–Z, 0–9 or . , ; : ! ? ' -";
  if (!text.trim()) return 'Add a letter, digit or mark.';
  return '';
}

// Keep an indicator and its symbol together across a soft wrap.
export function encode(line) {
  let numeric = false;
  return [...line].map(char => {
    const n = digits.indexOf(char);
    const i = letters.indexOf(char.toLowerCase());
    let masks = [];
    if (n !== -1) {
      if (!numeric) masks.push(NUMBER);
      masks.push(alphabet[n]);
      numeric = true;
    } else if (i !== -1) {
      if (char === char.toUpperCase()) masks.push(CAPITAL);
      else if (numeric && i < 10) masks.push(LETTER);
      masks.push(alphabet[i]);
      numeric = false;
    } else {
      masks.push(signs[char]);
      if (char !== ',' && char !== '.') numeric = false;
    }
    return masks;
  });
}

export function translate(masks) {
  let numeric = false, upper = false, text = '';
  for (const mask of masks) {
    if (mask === NUMBER) { numeric = true; continue; }
    if (mask === LETTER) { numeric = false; continue; }
    if (mask === CAPITAL) { upper = true; numeric = false; continue; }
    const index = alphabet.indexOf(mask);
    if (numeric && index >= 0 && index < 10) text += digits[index];
    else {
      const symbol = byMask.get(mask);
      if (symbol === undefined) throw Error('Unrecognized cell');
      text += upper ? symbol.toUpperCase() : symbol;
      if (symbol !== '.' && symbol !== ',') numeric = false;
    }
    upper = false;
  }
  return text;
}

// The sheet model is in local page units. Text wraps inside the paper, but
// hard line breaks and blank margins remain layout hints during recognition.
export const WIDTH = 660, HEIGHT = 408, PITCH_X = 2.64, PITCH_Y = 4.25;
export function emboss(text,mode='document') {
  if(!['document','signs'].includes(mode)) throw Error('Choose Document or Signs');
  const sign=mode==='signs';
  const err = validate(text);
  if (err) throw Error(err);
  const lines = text.split('\n').map(encode);
  const count = lines.reduce((n,line)=>n+line.flat().length,0);
  const columns = Math.max(sign ? 14 : 8,Math.ceil(Math.sqrt(count * (sign ? 5 : 3.2))));
  const rows = [];
  for (const line of lines) {
    let row = {masks:[], hard:true};
    rows.push(row);
    for (let i=0; i<line.length; i++) {
      const wordStart = i && line[i-1][0] === 0;
      let wordLength = 0;
      if (wordStart) {
        for(let j=i; j<line.length && line[j][0]!==0; j++) wordLength += line[j].length;
      }
      if (row.masks.length + line[i].length > columns ||
          (wordStart && wordLength <= columns && row.masks.length + wordLength > columns)) {
        // A space consumed by a soft line wrap belongs in the transcript,
        // not in a vacant column beyond the right edge of the paper.
        if (row.masks.at(-1)===0) { row.masks.pop(); row.spaceAfter=true; }
        row = {masks:[], hard:false};
        rows.push(row);
      }
      row.masks.push(...line[i]);
    }
  }
  const spanX = (Math.max(...rows.map(r=>r.masks.length))-1)*PITCH_X + 1;
  const spanY = (rows.length-1)*PITCH_Y + 2;
  const step = Math.min(sign ? 42 : 51, (sign ? 526 : 496)/(spanX+1.3), (sign ? 142 : 232)/(spanY+1.3));
  const x = (WIDTH - spanX*step)/2, y = (sign ? 264 : HEIGHT/2) - spanY*step/2;
  const layout = {x, y, step, rows:rows.map(r=>({length:r.masks.length,hard:r.hard,spaceAfter:!!r.spaceAfter}))};
  const dots = [];
  rows.forEach((row,r)=>row.masks.forEach((mask,c)=>{
    for (let bit=0;bit<6;bit++) {
      if (mask & (1<<bit)) dots.push({
        id:r+'-'+c+'-'+bit,
        x:x+step*(PITCH_X*c+Math.floor(bit/3)),
        y:y+step*(PITCH_Y*r+bit%3)
      });
    }
  }));
  return {dots,layout,mode};
}

// Approximate local maxima from a first pass. Return only measured positions.
// This deterministic jitter and offset stand in for image-model predictions.
export function detect(dots, step) {
  return dots.map(({x,y},i)=>({
    x:x + step*(0.105 + 0.102*Math.sin(6.7*i+0.2)),
    y:y + step*(-0.084 + 0.103*Math.cos(8.5*i+2))
  }));
}

function nearest(value, pitch, size) {
  const group = Math.round((value - (size-1)/2)/pitch);
  return group*pitch+Math.max(0,Math.min(size-1,Math.round(value-group*pitch)));
}

// Alternating nearest-site assignment and least-squares fitting on each axis.
// Start from approximate page bounds, not the original dot or cell labels.
function fitAxis(values, origin, step, pitch, size) {
  for(let i=0;i<3;i++) {
    const sites = values.map(v=>nearest((v-origin)/step,pitch,size));
    const u = sites.reduce((s,n)=>s+n,0)/sites.length;
    const v = values.reduce((s,n)=>s+n,0)/values.length;
    let variance=0, covariance=0;
    sites.forEach((n,j)=>{
      variance += (n-u)**2;
      covariance += (n-u)*(values[j]-v);
    });
    if (variance > 0.05) step=covariance/variance;
    origin=v-step*u;
  }
  return {origin,step};
}
export function fitGrid(points,layout) {
  return {
    x:fitAxis(points.map(p=>p.x),layout.x,layout.step,PITCH_X,2),
    y:fitAxis(points.map(p=>p.y),layout.y,layout.step,PITCH_Y,3)
  };
}

export function decode(points,grid,rows) {
  const cells = rows.map(r=>new Array(r.length).fill(0));
  for (const p of points) {
    const x = (p.x-grid.x.origin)/grid.x.step, y = (p.y-grid.y.origin)/grid.y.step;
    const c = Math.round((x-.5)/PITCH_X), r = Math.round((y-1)/PITCH_Y);
    const dx = Math.round(x-c*PITCH_X), dy = Math.round(y-r*PITCH_Y);
    if (!cells[r] || c<0 || c>=cells[r].length || dx<0 || dx>1 || dy<0 || dy>2) {
      throw Error('Candidate outside fitted grid');
    }
    cells[r][c] |= 1<<(dx*3+dy);
  }
  const lines=[];
  cells.forEach((row,i)=>{
    if(rows[i].hard) lines.push([]);
    lines[lines.length-1].push(...row);
    if(rows[i].spaceAfter) lines[lines.length-1].push(0);
  });
  const raw = lines.map(line=>line.map(m=>String.fromCodePoint(0x2800+m)).join('')).join('\n');
  return {cells,raw,text:lines.map(translate).join('\n')};
}

// A synthetic camera gives each mode a different starting coordinate system.
// Only measurements, camera calibration and layout hints go to the fit.
function project({x,y},a){
  const scale=1/(1+a*y);
  return {x:(x+0.09*y)*scale,y:y*scale};
}
function rectify({x,y},a){
  const scale=1/(1-a*y);
  return {x:(x-.09*y)*scale,y:y*scale};
}
export function documentPass(dots, step) {
  const a=.00031;
  const outline=[{x:0,y:0},{x:WIDTH,y:0},{x:WIDTH,y:HEIGHT},{x:0,y:HEIGHT}].map(p=>project(p,a));
  const oriented=outline[1].x>outline[0].x && outline[2].y>outline[1].y;
  if (!oriented) throw Error('Sheet orientation unavailable');
  const upright=dots.map(d=>rectify(project(d,a),a));
  const tiles=[];
  for (let y=0;y<HEIGHT;y+=HEIGHT/2) for(let x=0;x<WIDTH;x+=WIDTH/3) {
    const members=upright.filter(p=>p.x>=x && p.x<x+WIDTH/3 && p.y>=y && p.y<y+HEIGHT/2);
    const peaks=detect(members,step);
    tiles.push({x,y,width:WIDTH/3,height:HEIGHT/2,peaks});
  }
  return {points:tiles.flatMap(t=>t.peaks),tiles,outline};
}

export function signsPass(dots, step) {
  // Project a smaller mounted plaque into the wider scene. Candidate positions
  // are synthetic. In the app a learned detector supplies the region.
  const k=.68, left=134, top=61;
  const scene=dots.map(d=>({x:left+k*d.x,y:top+k*d.y}));
  const bounds=(axis)=>{
    const values=scene.map(d=>d[axis]);
    const padding=k*(step*.75+12);
    return [Math.min(...values)-padding,Math.max(...values)+padding];
  };
  const [x0,x1]=bounds('x'),[y0,y1]=bounds('y');
  const region={x:(x0-left)/k,y:(y0-top)/k,width:(x1-x0)/k,height:(y1-y0)/k};
  const crop=scene.map(p=>({x:(p.x-x0)/k,y:(p.y-y0)/k}));
  // Illustrate the two cell-reading paths with two noisy measurements.
  // Neither reads the printed legend on the plaque.
  const first=detect(crop,step);
  const second=crop.map((p,i)=>({x:p.x-step*.12*Math.sin(i*3.8),y:p.y+step*.16*Math.cos(i*4.7)}));
  const points=first.map((p,i)=>({
    x:region.x+.5*(p.x+second[i].x),
    y:region.y+.5*(p.y+second[i].y)
  }));
  return {points,region,crop};
}

export function recognize(page) {
  const pass=page.mode==='signs' ? signsPass : documentPass;
  const measurements=pass(page.dots,page.layout.step);
  const grid=fitGrid(measurements.points,page.layout);
  return {...measurements,grid,...decode(measurements.points,grid,page.layout.rows)};
}


// Fit all visible grid sites as well as the measured region. Whitespace can
// put the first detected dot far from the start of a row.
export function cropView({grid, cells, region}) {
  const columns=Math.max(...cells.map(row=>row.length));
  const left=Math.min(region.x, grid.x.origin-.8*grid.x.step);
  const top=Math.min(region.y, grid.y.origin-.8*grid.y.step);
  const right=Math.max(region.x+region.width,grid.x.origin+((columns-1)*PITCH_X+1.8)*grid.x.step);
  const bottom=Math.max(region.y+region.height,grid.y.origin+((cells.length-1)*PITCH_Y+2.8)*grid.y.step);
  const zoom=Math.min(2.08,620/(right-left),310/(bottom-top));
  return {zoom, offsetX:(WIDTH-left-right)*.5*zoom/WIDTH, offsetY:(HEIGHT-top-bottom)*.5*zoom/HEIGHT};
}
