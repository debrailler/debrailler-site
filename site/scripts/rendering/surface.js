import { planOpening, planReveal } from "./reveal.js";

const LOAD_GRACE_MS = 450;
const REDUCED_NOTE = "Reduced motion is on. Choose any step to inspect it.";
const FALLBACK_NOTE = "WebGL is unavailable. The static 2D diagram shows the same steps.";

// The SVG is always populated as a fallback. Load Three.js only when visible.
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
  let message = "";
  let reduced = prefersReducedMotion();

  function describe(next = message) {
    message = next;
    note.textContent = [message, reduced && REDUCED_NOTE].filter(Boolean).join(" ");
  }

  function useDiagram(reason) {
    renderer?.dispose();
    renderer = null;
    container.classList.remove("webgl");
    container.classList.add("diagram");
    describe(reason);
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
    // Context loss or page exit can invalidate a pending import.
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
      describe("The page uses a local Three.js scene for the raised dots.");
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
    } else if (!request) {
      loadRenderer();
    } else {
      activate();
    }
  }

  function motionChanged() {
    const next = prefersReducedMotion();
    if (next === reduced) return;
    reduced = next;
    if (reduced) {
      // Settle the current stage once, without discarding the renderer or
      // restarting an in-flight lazy import.
      pendingPlan = null;
      paint();
    }
    describe();
  }

  function observe(scene, callback) {
    onReady = callback;
    describe();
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
      request = null;
      clearTimeout(graceTimer);
      useDiagram(FALLBACK_NOTE);
      activate();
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
    if (!reduced && page.dots.length) {
      pendingPlan = opening ? planOpening(page) : planReveal(page, previousIds);
    }
    paint();
  }

  return {
    show,
    setCurved(value) {
      curved = value;
      renderer?.setCurl(value, reduced);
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
