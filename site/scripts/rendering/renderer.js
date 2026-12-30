import {
  WebGLRenderer,
  OrthographicCamera,
  Scene,
  PlaneGeometry,
  ShaderMaterial,
  Mesh,
  InstancedMesh,
  Matrix4,
  DynamicDrawUsage,
} from "../../vendor/three.mjs";
import { WIDTH, HEIGHT } from "../braille/layout.js";
import { MAX_CHARACTERS } from "../braille/codec.js";
import { createCameraView } from "./camera.js";
import { EDIT_RISE, pullProgress } from "./reveal.js";
import { planeVertex, planeFragment, reliefVertex, reliefFragment } from "./shaders.js";

function createScene(uniforms) {
  const scene = new Scene();
  const paper = new Mesh(
    new PlaneGeometry(WIDTH, HEIGHT, 384, 1),
    new ShaderMaterial({ uniforms, vertexShader: planeVertex, fragmentShader: planeFragment }),
  );
  const detailed = new PlaneGeometry(2, 2, 36, 36);
  const small = new PlaneGeometry(2, 2, 12, 12);
  const domes = new InstancedMesh(
    detailed,
    new ShaderMaterial({ uniforms, vertexShader: reliefVertex, fragmentShader: reliefFragment }),
    MAX_CHARACTERS * 2 * 6, // At most two six-dot cells per input character.
  );
  domes.instanceMatrix.setUsage(DynamicDrawUsage);
  domes.frustumCulled = false;
  domes.count = 0;
  scene.add(paper, domes);

  function dispose() {
    detailed.dispose();
    small.dispose();
    paper.geometry.dispose();
    paper.material.dispose();
    domes.material.dispose();
    domes.dispose();
  }
  return { scene, domes, detailed, small, dispose };
}

export function createRelief(canvas, context) {
  const renderer = new WebGLRenderer({
    canvas,
    context,
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
  });
  const camera = new OrthographicCamera(-WIDTH / 2, WIDTH / 2, HEIGHT / 2, -HEIGHT / 2, 0.01, 500);
  camera.position.z = 200;
  const view = createCameraView(canvas, camera);
  const uniforms = { plaque: { value: 0 }, closeUp: { value: 0 }, curl: { value: 0 } };
  const surface = createScene(uniforms);
  const matrix = new Matrix4();

  let width = 0;
  let frame = 0;
  let hidden = false;
  let dots = [];
  let radius = 0;
  let plan = null;
  let startTime = 0;
  let cursor = 0;
  let paused = false;
  let targetCurl = 0;
  let fromCurl = 0;
  let foldStart = 0;

  function setCurl(curved, immediate = false) {
    const target = curved ? 1 : 0;
    if (immediate) {
      if (target === targetCurl && uniforms.curl.value === target) return;
      // Reduced motion still renders the same complete 3D surface and pose.
      stopFrame();
      targetCurl = uniforms.curl.value = target;
      draw(performance.now());
      return;
    }
    if (target === targetCurl) return;
    fromCurl = uniforms.curl.value;
    targetCurl = target;
    foldStart = performance.now();
    if (!frame && !hidden) frame = requestAnimationFrame(draw);
  }

  function updateDots() {
    // When the dots shrink to a few pixels, switch to a coarser mesh.
    const pixelRadius = (radius * width * camera.zoom) / WIDTH;
    const { domes } = surface;
    domes.geometry = pixelRadius < 8 ? surface.small : surface.detailed;
    const halfWidth = WIDTH / (2 * camera.zoom) + 2.5 * radius;
    const halfHeight = HEIGHT / (2 * camera.zoom) + 2.5 * radius;
    let count = 0;
    for (const [index, dot] of dots.entries()) {
      const delay = plan?.delays[index] ?? -1;
      const progress = delay < 0 ? 1 : (cursor - delay) / (plan.rise ?? EDIT_RISE);
      if (progress <= 0) continue;
      const x = dot.x - WIDTH / 2;
      const y = HEIGHT / 2 - dot.y;
      if (
        Math.abs(x - camera.position.x) > halfWidth ||
        Math.abs(y - camera.position.y) > halfHeight
      ) {
        continue;
      }
      // The footprint stays fixed. The vertex shader reads lift progress from Z.
      matrix.makeScale(radius, radius, 1).setPosition(x, y, Math.min(1, progress));
      domes.setMatrixAt(count++, matrix);
    }
    domes.count = count;
    domes.instanceMatrix.needsUpdate = true;
  }

  function draw(now) {
    frame = 0;
    if (hidden) return;
    if (plan && !paused) {
      const elapsed = Math.max(0, now - startTime);
      // Avoid simultaneous starts after a missed paint. Catch up fully on slow devices.
      const limitStep = plan.interval && elapsed <= plan.duration + EDIT_RISE;
      cursor = limitStep ? Math.min(elapsed, cursor + plan.interval) : elapsed;
      if (cursor >= plan.duration) plan = null;
    }
    if (uniforms.curl.value !== targetCurl) {
      const t = Math.max(0, Math.min(1, (now - foldStart) / 650));
      uniforms.curl.value = fromCurl + (targetCurl - fromCurl) * t * t * (3 - 2 * t);
      if (t === 1) uniforms.curl.value = targetCurl;
    }
    canvas.classList.toggle("bending", uniforms.curl.value !== targetCurl);
    const progress = plan?.focus ? pullProgress(cursor) : 1;
    uniforms.closeUp.value = 1 - progress;
    view.update(plan?.focus, progress, uniforms.plaque.value === 1);
    updateDots();
    renderer.render(surface.scene, camera);
    if ((plan && !paused) || uniforms.curl.value !== targetCurl)
      frame = requestAnimationFrame(draw);
  }

  function stopFrame() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  /**
   * @param {import("../braille/layout.js").Page} page
   * @param {import("./reveal.js").RevealPlan | null} animation
   * @param {boolean} curved
   */
  function render(page, animation = null, curved = false) {
    stopFrame();
    const sign = page.mode === "signs";
    uniforms.plaque.value = sign ? 1 : 0;
    targetCurl = !sign && curved && page.dots.length ? 1 : 0;
    uniforms.curl.value = targetCurl;
    radius = page.layout.step * (sign ? 0.425 : 0.427);
    dots = page.dots;
    plan = animation;
    paused = false;
    cursor = 0;
    startTime = performance.now();
    draw(startTime);
  }

  function finish() {
    if (!plan) return;
    stopFrame();
    plan = null;
    paused = false;
    draw(performance.now());
  }

  function pause() {
    // Only the opening holds a camera pose. Edits settle immediately.
    if (!plan?.focus) return finish();
    stopFrame();
    paused = true;
  }

  function resume() {
    if (!paused) return false;
    paused = false;
    startTime = performance.now() - cursor;
    draw(performance.now());
    return true;
  }

  function resize() {
    if (hidden) return;
    view.resize();
    const density = Math.min(Math.max(1.65, devicePixelRatio || 1), 2);
    const nextWidth = Math.min(1340, Math.round(canvas.clientWidth * density));
    if (!nextWidth || nextWidth === width) return;
    width = nextWidth;
    renderer.setSize(width, Math.round((width * HEIGHT) / WIDTH), false);
    if (!frame) draw(performance.now());
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  function setHidden(value) {
    if (hidden === value) return;
    hidden = value;
    if (hidden) {
      stopFrame();
      view.reset();
    } else {
      resize();
      if (!frame) draw(performance.now());
    }
  }

  function dispose() {
    stopFrame();
    view.reset();
    canvas.classList.remove("bending");
    observer.disconnect();
    surface.dispose();
    renderer.dispose();
  }

  return {
    render,
    setCurl,
    finish,
    pause,
    resume,
    setHidden,
    dispose,
    remainingMs() {
      if (!plan) return 0;
      const elapsed = paused ? cursor : performance.now() - startTime;
      return Math.max(0, plan.duration - elapsed);
    },
  };
}
