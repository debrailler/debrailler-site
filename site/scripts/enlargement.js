// Keep ordinary image links for no-script and modified clicks.
export function setupEnlargement(dialog) {
  const image = new Image();
  const title = dialog.querySelector("h2");
  const original = dialog.querySelector("a");
  for (const link of document.querySelectorAll(".photo-open, .step-visual")) {
    link.setAttribute("role", "button");
    link.setAttribute("aria-haspopup", "dialog");
    link.addEventListener("keydown", (event) => {
      if (event.key !== " ") return;
      event.preventDefault();
      link.click();
    });
    link.addEventListener("click", (event) => {
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      event.preventDefault();
      title.textContent = link.closest("figure, li").querySelector("h3").textContent;
      image.alt = link.querySelector("img").alt;
      image.src = original.href = link.href;
      original.before(image);
      // Safari does not always focus a tapped control. Native close and Escape
      // return to the element that had focus just before showModal().
      link.focus({ preventScroll: true });
      dialog.showModal();
    });
  }
}
