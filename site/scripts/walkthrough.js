// Keep both sequences in the layout so changing readers never moves the page.
// Without script, the selector stays hidden and both sequences are readable.
export function setupWalkthrough(root) {
  if (!root) return;
  const controls = root.querySelector(".walk-controls");
  const buttons = [...controls.querySelectorAll("[data-walk]")];
  const panels = buttons.map((button) =>
    root.querySelector("#" + button.getAttribute("aria-controls")),
  );
  const status = root.querySelector("#walk-status");

  function select(active) {
    buttons.forEach((button, index) => {
      const selected = button === active;
      button.setAttribute("aria-pressed", String(selected));
      panels[index].inert = !selected;
      panels[index].setAttribute("aria-hidden", String(!selected));
    });
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      select(button);
      status.textContent = button.textContent.trim() + " walkthrough selected.";
    });
  }
  select(buttons[0]);
  root.classList.add("has-selector");
  controls.hidden = false;
}
