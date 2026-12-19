import {rise} from './reveal.mjs';
// One substrate and one instanced mesh. The relief and base share the
// same material function, texture coordinates, lighting and contact plane.
import {WebGLRenderer, OrthographicCamera, Scene, PlaneGeometry, SphereGeometry, ShaderMaterial, Mesh, InstancedMesh, Matrix4, DynamicDrawUsage} from './vendor/three.mjs';
import {WIDTH as W, HEIGHT as H} from './recognition.mjs';

const planeVertex = `
  varying vec2 at;
  void main() {
    at = uv;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }`;
const material = `
  uniform float plaque;
  varying vec2 at;
  float noiseAt(vec2 uv) {
    vec3 q=fract(vec3(uv.xyx)*vec3(.1031,.11369,.13787));
    q+=dot(q,q.yzx+19.19);
    return fract((q.x+q.y)*q.z)-.5;
  }
  vec3 stock(vec2 uv) {
    vec2 surface=uv*vec2(660.,408.);
    float edge=1.-smoothstep(0.,.034,1.-uv.x);
    float falloff = smoothstep(.02,1.46,length((uv-vec2(.18,.92))*vec2(1.14,1.)));
    float fine=noiseAt(floor(surface*1.65));
    float fiber=noiseAt(floor(surface*vec2(.71,1.3)));
    float waviness=sin(surface.x*.026+.54*cos(surface.y*.023))*.005;
    float curl=sin(uv.x*3.14159)*.008-.028*edge;
    vec3 natural=mix(vec3(1.,.985,.944),vec3(.872,.842,.786),falloff);
    natural+=waviness+curl+fine*.048+fiber*.026;
    if(plaque<.5) return natural;
    // A fine horizontal brush sits under the broad reflection of the window.
    float brush=noiseAt(floor(surface*vec2(.018,1.4)));
    vec3 metal=mix(vec3(.175,.302,.407),vec3(.052,.124,.207),falloff);
    metal+=.023*brush+.024*fine;
    float reflection=uv.x-.34*uv.y;
    metal+=vec3(.048,.056,.065)*exp(-37.*pow(abs(reflection-.055),2.));
    metal+=.019*exp(-135.*abs(reflection+.155));
    // Signed distance to a rounded rectangle. Light comes from the upper left.
    vec2 q=abs(surface-vec2(330.,204.))-vec2(309.,183.);
    float inset=21.-(length(max(q,vec2(0.)))+min(max(q.x,q.y),0.));
    vec2 bevel=normalize(max(q,vec2(.00001)))*sign(uv-.5);
    float side=dot(bevel,vec2(-.68,.73));
    float rim=(1.-smoothstep(.9,4.2,inset))*.21;
    float glint=(1.-smoothstep(0.,1.25,abs(inset-1.7)))*.22;
    return metal+rim*side+glint*max(0.,side);
  }`;
const planeFragment = material+`
  void main(){gl_FragColor=vec4(stock(at),1.);}`;

// Each instance starts as a patch of the substrate. The center moves out in Z
// and the shoulder rounds out as material is displaced. Both displacement and
// its first derivative vanish at the rim, which stays seated throughout.
const reliefVertex = `
  varying vec2 at;
  varying vec2 local;
  varying float lift;
  varying float height;
  uniform float plaque;
  void main() {
    local=position.xy*1.22;
    float u=min(1.,dot(local,local));
    float radius=instanceMatrix[0][0];
    lift=instanceMatrix[3].z;
    height=lift*mix(.458,.61,plaque);
    float shoulder=mix(.16,1.,lift);
    float z=radius*height*(1.-u)*(1.-u)*(1.+shoulder*u);
    vec3 p=vec3(instanceMatrix[3].xy+radius*local,z);
    at=p.xy/vec2(660.,408.)+.5;
    // Oblique parallel projection makes the apex travel relative to its
    // fixed footprint, without moving the page grid or touching the camera.
    p.xy+=p.z*vec2(.13,.51);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }`;
const reliefFragment = material+`
  varying vec2 local;
  varying float lift;
  varying float height;
  void main(){
    vec3 base=stock(at);
    float r=length(local);
    float u=min(1.,r*r);
    float k=mix(.16,1.,lift);
    // Derivative of the very same profile used in the vertex shader.
    float slope=height*2.*(1.-u)*(2.-k+3.*k*u);
    vec3 n=normalize(vec3(slope*local,1.));
    vec3 l=normalize(vec3(-.72,.81,.42));
    vec3 view=normalize(vec3(-.13,-.51,1.));
    float light=dot(l,n)-l.z;
    float contact=smoothstep(.54,.9,r)*(1.-smoothstep(.9,1.17,r));
    vec2 projectedShadow=local+normalize(l.xy)*height*.67;
    float shadow=(1.-smoothstep(.54,.99,length(projectedShadow)))*smoothstep(.42,.89,r);
    float ao=height*(.095*contact+.5*shadow)*(1.+plaque*.36);
    vec3 halfVector=normalize(l+view);
    float spec=pow(max(0.,dot(n,halfVector)),27.);
    float rest=pow(max(0.,halfVector.z),27.);
    float sheen=pow(max(0.,dot(n,halfVector)),9.)-pow(max(0.,halfVector.z),9.);
    float gloss=(spec-rest)*mix(.105,.45,plaque)+sheen*.082*plaque;
    vec3 c=base*(1.-max(0.,-light)*.68-ao)+max(0.,light)*mix(.4,.48,plaque)+gloss;
    gl_FragColor=vec4(mix(base,c,1.-smoothstep(1.12,1.215,r)),1.);
  }`;
export function createRelief(canvas, context) {
  const renderer = new WebGLRenderer({canvas,context,alpha:false,antialias:true,powerPreference:'low-power'});
  const scene=new Scene();
  const camera=new OrthographicCamera(-W/2,W/2,H/2,-H/2,.01,500);
  camera.position.z=200;
  const uniforms={plaque:{value:0}};
  const paper=new Mesh(new PlaneGeometry(W,H), new ShaderMaterial({uniforms,vertexShader:planeVertex,fragmentShader:planeFragment}));
  paper.position.z=0;
  scene.add(paper);
  function layer(geometry,material) {
    const mesh=new InstancedMesh(geometry,new ShaderMaterial(material),320);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled=false;
    mesh.count=0;
    scene.add(mesh);
    return mesh;
  }
  const domes=layer(new SphereGeometry(1,24,13,0,Math.PI*2,0,Math.PI/2).rotateX(Math.PI/2),
    {uniforms,vertexShader:reliefVertex,fragmentShader:reliefFragment});
  const matrix=new Matrix4();
  let width=0, frame=0, hidden=false, disposed=false, start=0, animation=[];
  let cursor=0, interval=0, duration=0;
  const smooth=t=>t<=0 ? 0 : t>=1 ? 1 : t*t*(3-2*t);
  function draw(now) {
    frame=0;
    if(hidden || disposed) return;
    // Missed paints should not turn into simultaneous starts. Recover time
    // between beats, with a hard stop for very slow devices.
    const elapsed=Math.max(0,now-start);
    cursor=elapsed>duration+320 ? elapsed : Math.min(elapsed,cursor+interval);
    let more=false;
    for(let i=0;i<animation.length;i++) {
      const d=animation[i];
      const t=d.delay<0?1:(cursor-d.delay)/rise;
      if(t<1) more=true;
      // Keep the same fixed footprint and instance at every frame. The shader
      // uses the Z component of the translation as its material lift parameter.
      matrix.makeScale(d.radius,d.radius,1).setPosition(d.x-W/2,H/2-d.y,smooth(t));
      domes.setMatrixAt(i,matrix);
    }
    domes.count=animation.length;
    domes.instanceMatrix.needsUpdate=true;
    renderer.render(scene,camera);
    if(more) frame=requestAnimationFrame(draw);
    else for(const d of animation) d.delay=-1;
  }
  function finish() {
    cancelAnimationFrame(frame);
    animation.forEach(d=>d.delay=-1);
    draw(performance.now());
  }
  function resize() {
    if(disposed||hidden) return;
    const w=Math.min(1340,Math.round(canvas.clientWidth*Math.min(devicePixelRatio||1,2)));
    if (w && w!==width) {
      width=w;
      renderer.setSize(w, Math.round(w*H/W), false);
      if(!frame) draw(performance.now());
    }
  }
  const observer=new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  return {
    render(page,plan=null) {
      cancelAnimationFrame(frame);
      const sign=page.mode==='signs'?1:0;
      uniforms.plaque.value=sign;
      animation=page.dots.map((d,i)=>({...d,radius:page.layout.step*(sign ? .425 : .409),
        delay:plan?.delays[i] ?? -1}));
      const now=performance.now();
      start=plan?.start ?? now;
      interval=plan?.interval ?? 0;
      duration=plan?.duration ?? 0;
      cursor=Math.max(0,now-start);
      draw(now);
    },
    finish(){if(frame) finish();},
    setHidden(value) {
      if(value===hidden) return;
      hidden=value;
      if(hidden) { cancelAnimationFrame(frame); frame=0; }
      else { resize(); finish(); }
    },
    dispose() {
      if(disposed) return;
      disposed=true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      for(const mesh of [domes,paper]){
        mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose?.();
      }
      renderer.dispose();
    }
  };
}
