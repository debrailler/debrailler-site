// Both single-page examples are readable without JavaScript. After enhancement,
// tabs toggle between them in a shared grid so the table never jumps vertically.
export function setupExamples(root) {
  if (!root) return;
  const controls = root.querySelector(".callout-controls");
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const panels = [...root.querySelectorAll('[role="tabpanel"]')];
  if (!controls || tabs.length === 0 || tabs.length !== panels.length) return;

  function select(index, moveFocus = false) {
    tabs.forEach((tab, position) => {
      const active = position === index;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      panels[position].inert = !active;
      panels[position].setAttribute("aria-hidden", String(!active));
    });
    if (moveFocus) tabs[index].focus();
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => select(index));
    tab.addEventListener("keydown", (event) => {
      let next = null;
      if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = tabs.length - 1;
      if (next === null) return;
      event.preventDefault();
      select(next, true);
    });
  });

  root.classList.add("tabbed");
  controls.hidden = false;
  select(0);
}
