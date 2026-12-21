// Without this enhancement each figure and its full-size link remain in reading order.
export function setupFieldCarousel(root) {
  if (!root) return;
  const controls = root.querySelector(".photo-controls");
  const rail = root.querySelector(".photo-choices");
  const deck = root.querySelector(".photo-slides");
  const slides = [...deck.querySelectorAll("figure")];
  const thumbs = [...rail.querySelectorAll("button")];
  if (slides.length < 2 || slides.length !== thumbs.length) return;

  const previous = controls.querySelector("[data-prev]");
  const next = controls.querySelector("[data-next]");
  const count = controls.querySelector(".photo-index");
  const announcement = root.querySelector("[data-announcement]");
  const pad = (n) => String(n).padStart(2, "0");
  let current = 0;
  function select(index) {
    const target = (index + slides.length) % slides.length;
    if (target !== current && slides[current].contains(document.activeElement)) {
      // Focus must stay on a usable control when the current link goes inert.
      next.focus({ preventScroll: true });
    }
    current = target;
    slides.forEach((slide, i) => {
      slide.inert = i !== current;
      slide.setAttribute("aria-hidden", String(slide.inert));
      thumbs[i].setAttribute("aria-pressed", String(i === current));
    });
    count.textContent = pad(current + 1) + " / " + pad(slides.length);
    const slide = slides[current];
    const label = slide.querySelector("h3").textContent;
    const reading = slide.querySelector(".read-text");
    announcement.replaceChildren(
      "Photo " + (current + 1) + " of " + slides.length + ". " + label + ". ",
    );
    const spoken = document.createElement("span");
    spoken.lang = reading.lang;
    spoken.textContent = reading.textContent;
    announcement.append(spoken);
  }
  previous.addEventListener("click", () => select(current - 1));
  next.addEventListener("click", () => select(current + 1));
  thumbs.forEach((button, i) => button.addEventListener("click", () => select(i)));
  root.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const keys = {
      ArrowLeft: current - 1,
      ArrowRight: current + 1,
      Home: 0,
      End: slides.length - 1,
    };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    select(keys[event.key]);
    if (rail.contains(event.target)) thumbs[current].focus({ preventScroll: true });
  });

  // Leave vertical panning and pinch zoom to the browser. A tap follows the image link.
  let start = null;
  let swiped = false;
  deck.addEventListener("pointerdown", (e) => {
    swiped = false;
    start =
      e.isPrimary && e.pointerType !== "mouse"
        ? { x: e.clientX, y: e.clientY, id: e.pointerId }
        : null;
  });
  // A fast swipe can start browser momentum and swallow the next tap.
  // Cancel only an established single-finger horizontal gesture on this deck.
  deck.addEventListener(
    "touchmove",
    (event) => {
      if (!start || !event.cancelable || event.touches.length !== 1) return;
      const finger = event.touches[0];
      const dx = Math.abs(finger.clientX - start.x);
      const dy = Math.abs(finger.clientY - start.y);
      if (dx > 10 && dx > 1.5 * dy) event.preventDefault();
    },
    { passive: false },
  );
  deck.addEventListener("pointercancel", () => {
    start = null;
  });
  deck.addEventListener("pointerup", (e) => {
    if (!start || start.id !== e.pointerId) return;
    const x = e.clientX - start.x,
      y = e.clientY - start.y;
    start = null;
    if (Math.abs(x) < 38 || Math.abs(x) < 1.5 * Math.abs(y)) return;
    swiped = true;
    select(current + (x < 0 ? 1 : -1));
  });
  deck.addEventListener(
    "click",
    (e) => {
      if (swiped && e.detail > 0) e.preventDefault();
      swiped = false;
    },
    true,
  );

  root.setAttribute("aria-roledescription", "carousel");
  root.classList.add("has-slides");
  // Seed the initial position silently. Announce only user-initiated changes.
  select(0);
  announcement.setAttribute("aria-live", "polite");
  controls.hidden = rail.hidden = false;
}
