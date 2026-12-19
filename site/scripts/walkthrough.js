const ROTATION_MS = 11_000;

// Both walkthroughs are readable without JavaScript. After enhancement the
// inactive one still contributes to layout, but leaves the reading and tab order.
export function setupWalkthrough(root, prefersReducedMotion) {
  const slides = root.querySelector(".walkthroughs");
  const panels = [...slides.querySelectorAll(".walk")];
  const buttons = [...root.querySelectorAll("[data-walk]")];
  const toggle = root.querySelector("#cycle");
  const status = root.querySelector("#walk-status");
  let active = 0;
  let visible = false;
  let hovering = false;
  let paused = false;
  let timer;

  function canRotate() {
    if (paused || !visible || document.hidden || prefersReducedMotion()) return false;
    return !hovering && !root.contains(document.activeElement);
  }

  function schedule() {
    clearTimeout(timer);
    toggle.hidden = prefersReducedMotion();
    const action = paused ? "Play" : "Pause";
    toggle.querySelector("span").textContent = action;
    toggle.setAttribute("aria-label", `${action} walkthrough rotation`);
    toggle
      .querySelector("path")
      .setAttribute("d", paused ? "M6 4 18 12 6 20Z" : "M5 4h5v16H5zM14 4h5v16h-5z");
    if (!canRotate()) return;
    timer = setTimeout(() => {
      if (canRotate()) select((active + 1) % panels.length);
    }, ROTATION_MS);
  }

  function select(index) {
    if (active !== index) root.classList.add("switching");
    active = index;
    panels.forEach((panel, position) => {
      const selected = position === index;
      panel.inert = !selected;
      panel.setAttribute("aria-hidden", String(!selected));
      buttons[position].setAttribute("aria-pressed", String(selected));
    });
    schedule();
  }

  buttons.forEach((button, index) => {
    button.addEventListener("click", () => {
      paused = true;
      status.textContent = `${button.textContent.trim()} walkthrough selected.`;
      select(index);
    });
  });
  toggle.addEventListener("click", () => {
    paused = !paused;
    status.textContent = paused
      ? "Rotation paused."
      : "Rotation resumes when you leave these controls.";
    schedule();
  });
  root.addEventListener("focusin", schedule);
  root.addEventListener("focusout", () => queueMicrotask(schedule));
  for (const event of ["pointerenter", "pointerleave", "pointercancel"]) {
    root.addEventListener(event, () => {
      hovering = event === "pointerenter";
      schedule();
    });
  }

  const observer = new IntersectionObserver(
    (entries) => {
      const last = entries.at(-1);
      visible = last.isIntersecting && last.intersectionRatio >= 0.2;
      schedule();
    },
    { threshold: [0, 0.2] },
  );
  observer.observe(slides);
  document.addEventListener("visibilitychange", schedule);
  window.addEventListener("pagehide", () => {
    clearTimeout(timer);
    visible = false;
    observer.disconnect();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) observer.observe(slides);
  });

  root.setAttribute("aria-roledescription", "carousel");
  root.classList.add("rotating");
  root.querySelector(".walk-controls").hidden = false;
  select(0);
  return schedule;
}
