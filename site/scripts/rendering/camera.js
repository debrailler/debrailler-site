import { WIDTH, HEIGHT } from "../braille/layout.js";

const MAX_CSS_SCALE = 1.65;

// Ease into the CSS scale limit. Further enlargement uses the WebGL camera
// so the dots stay sharp while the page edges move with their backing.
function mountScale(zoom) {
  const blend = Math.max(0, Math.min(1, (zoom - MAX_CSS_SCALE + 0.2) / 0.4));
  return Math.min(zoom, MAX_CSS_SCALE - 0.2) + 0.2 * blend * (2 - blend);
}

export function createCameraView(canvas, camera) {
  const mount = canvas.closest(".mount");
  const viewport = mount.parentElement;
  const hardware = mount.querySelector(".hardware");
  let viewportRatio = 1;

  function resize() {
    viewportRatio = viewport.clientWidth / (canvas.clientWidth || 1);
  }

  function reset() {
    if (!viewport.classList.contains("opening")) return;
    camera.position.set(0, 0, 200);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    mount.style.removeProperty("transform");
    hardware.style.removeProperty("transform");
    viewport.style.removeProperty("clip-path");
    viewport.style.removeProperty("perspective");
    // Commit the unzoomed pose before CSS transitions resume, including
    // when a step button interrupts a close-up.
    void mount.offsetWidth;
    viewport.classList.remove("opening");
  }

  function positionCamera(focus, progress, sign) {
    const magnification = (WIDTH * viewportRatio) / focus.span;
    const zoom = magnification ** (1 - progress) * (sign ? 0.76 ** progress : 1);
    const scale = mountScale(zoom);
    camera.zoom = zoom / scale;
    const crop = 1 - 1 / camera.zoom;
    const startCrop = 1 - MAX_CSS_SCALE / magnification;
    function center(offset, size) {
      return Math.max(-size / 2, Math.min(size / 2, offset / startCrop)) * crop;
    }
    camera.position.set(center(focus.x, WIDTH), -center(focus.y, HEIGHT), 200);
    camera.updateProjectionMatrix();
    return scale;
  }

  function update(focus, progress, sign) {
    if (progress === 1) return reset();
    const scale = positionCamera(focus, progress, sign);
    const near = 1 - progress;
    const release = Math.max(0, (progress - 0.5) * 2);
    viewport.classList.add("opening");

    if (sign) {
      // The label and screws live outside WebGL and follow the same camera.
      const offsetX = (-100 * camera.position.x) / WIDTH;
      const offsetY = (100 * camera.position.y) / HEIGHT;
      hardware.style.transform = `scale(${camera.zoom}) translate(${offsetX}%, ${offsetY}%)`;
      viewport.style.perspective = `calc(clamp(500px, 96vw, 1240px) / ${Math.max(0.01, progress)})`;
      viewport.style.clipPath = `inset(${12.5 * (1 - release)}% 0 round 1.1rem)`;
      mount.style.transform = `translate(${5 * progress}%, ${-3 * progress}%)
        rotateY(${-17 * progress}deg) rotateX(${48 * near}deg) scale(${scale})`;
      return;
    }

    hardware.style.removeProperty("transform");
    const bleed = Math.max(0, (progress - 0.83) / 0.17) ** 2;
    const inset = 15.5 * (1 - release) - 17 * bleed;
    viewport.style.perspective = `${1250 / Math.max(0.01, progress)}px`;
    viewport.style.clipPath = `inset(${inset}% ${-12 * bleed}% round 1.1rem)`;
    mount.style.transform = `translateY(${-4 * progress}%) rotateZ(${-7 * near}deg)
      rotateX(${24 + 24 * near}deg) rotateY(${-8 * progress}deg)
      rotateZ(${-7 * progress}deg) scale(${scale})`;
  }

  return { resize, update, reset };
}
