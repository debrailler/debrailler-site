// Keep both panels in the grid to avoid a layout jump. Without script, both
// are readable and the selector stays hidden.
export function setupTabs(root) {
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const panels = tabs.map((tab) => document.getElementById(tab.getAttribute("aria-controls")));
  for (const panel of panels) panel.setAttribute("role", "tabpanel");

  function select(index, moveFocus = false) {
    tabs.forEach((tab, position) => {
      const active = position === index;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      panels[position].inert = !active;
      panels[position].setAttribute("aria-hidden", String(!active));
    });
    const link = root.querySelector(".open-app");
    if (link) link.setAttribute("href", "app/#" + tabs[index].id.slice(4));
    if (moveFocus) tabs[index].focus();
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => select(index));
    tab.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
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
  tabs[0].closest("[hidden]").hidden = false;
  select(0);
}
