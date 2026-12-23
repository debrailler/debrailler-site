import { planOpening, planReveal } from "./reveal.js";

const LOAD_GRACE_MS = 450;
const REDUCED_NOTE = "Reduced motion is on. Choose any step to inspect it.";
const FALLBACK_NOTE = "WebGL is unavailable. The static 2D diagram shows the same steps.";

// The SVG is always populated. Load Three.js only when the scene can animate.
export function createSurface(canvas, note, prefersReducedMotion) {
  const container = canvas.parentElement;
  let renderer = null;
  let page = null;
  let pendingPlan = null;
  let curved = false;
  let visible = false;
  let ready = false;
  let request = null;
  let graceTimer;
  let onReady;

  function useDiagram(message) {
    renderer?.dispose();
    renderer = null;
    container.classList.remove("webgl");
    container.classList.add("diagram");
    note.textContent = message;
  }

  function paint() {
    if (!ready) return;
    if (page) renderer?.render(page, pendingPlan, curved);
    pendingPlan = null;
  }

  function activate() {
    if (!visible || ready) return;
    ready = true;
    renderer?.setHidden(false);
    paint();
    onReady(true);
  }

  async function loadRenderer() {
    // A preference change or page exit can invalidate a pending import.
    const currentRequest = Symbol("renderer request");
    request = currentRequest;
    // A slow module load must not stall the controls or the static diagram.
    graceTimer = setTimeout(activate, LOAD_GRACE_MS);
    try {
      const context = canvas.getContext("webgl2", {
        alpha: true,
        antialias: true,
        powerPreference: "low-power",
      });
      if (!context || context.isContextLost()) return useDiagram(FALLBACK_NOTE);
      const { createRelief } = await import("./renderer.js");
      if (request !== currentRequest || context.isContextLost()) return;
      renderer = createRelief(canvas, context);
      renderer.setHidden(!visible);
      container.classList.remove("diagram");
      container.classList.add("webgl");
      note.textContent = "The page uses a local Three.js scene for the raised dots.";
      // After the grace period the SVG is already playing. Join at full view.
      if (ready) paint();
    } catch (error) {
      if (request !== currentRequest) return;
      console.warn("Could not start the Braille renderer", error);
      useDiagram("3D rendering could not start. The static 2D diagram shows the same steps.");
    } finally {
      if (request === currentRequest) {
        clearTimeout(graceTimer);
        activate();
      }
    }
  }

  function setVisible(value) {
    visible = value;
    if (!visible) {
      ready = false;
      renderer?.setHidden(true);
      renderer?.finish();
      onReady(false);
    } else if (!prefersReducedMotion() && !request) {
      loadRenderer();
    } else {
      activate();
    }
  }

  function motionChanged() {
    request = null;
    clearTimeout(graceTimer);
    pendingPlan = null;
    if (prefersReducedMotion()) {
      useDiagram(REDUCED_NOTE);
      activate();
    } else if (visible) {
      loadRenderer();
    }
  }

  function observe(scene, callback) {
    onReady = callback;
    if (prefersReducedMotion()) useDiagram(REDUCED_NOTE);
    let inView = false;
    function updateVisibility() {
      setVisible(inView && !document.hidden);
    }
    const observer = new IntersectionObserver((entries) => {
      inView = entries.at(-1).isIntersecting;
      updateVisibility();
    });
    observer.observe(scene);
    document.addEventListener("visibilitychange", updateVisibility);
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      useDiagram(prefersReducedMotion() ? REDUCED_NOTE : FALLBACK_NOTE);
    });
    canvas.addEventListener("webglcontextrestored", () => {
      request = null;
      updateVisibility();
    });
    window.addEventListener("pagehide", () => {
      observer.disconnect();
      inView = false;
      setVisible(false);
      request = null;
      clearTimeout(graceTimer);
      useDiagram("");
    });
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) observer.observe(scene);
    });
  }

  function show(nextPage, { opening = false } = {}) {
    const previousIds = new Set(page?.dots.map((dot) => dot.id));
    page = nextPage;
    pendingPlan = null;
    if (!prefersReducedMotion() && page.dots.length) {
      pendingPlan = opening ? planOpening(page) : planReveal(page, previousIds);
    }
    paint();
  }

  return {
    show,
    setCurved(value) {
      curved = value;
      renderer?.setCurl(value);
    },
    observe,
    motionChanged,
    replay() {
      show(page, { opening: true });
    },
    finish() {
      pendingPlan = null;
      renderer?.finish();
    },
    pause() {
      renderer?.pause();
    },
    resume() {
      return renderer?.resume() ?? false;
    },
    remainingMs() {
      return renderer?.remainingMs() ?? 0;
    },
  };
}
