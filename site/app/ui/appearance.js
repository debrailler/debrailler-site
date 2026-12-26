// Runs before styles load so the saved palette is used on the first frame.
(() => {
  const root = document.documentElement;
  // Show the static fallback only if module startup actually stalls.
  root.classList.add("opening");
  setTimeout(() => root.classList.remove("opening"), 1500);
  try {
    const saved = JSON.parse(localStorage.getItem("debrailler.reader") || "{}");
    if (["dark", "light"].includes(saved.theme)) root.dataset.theme = saved.theme;
    root.classList.toggle("reduce-motion", saved.reduce === true);
  } catch {
    // Follow the system when browser storage is blocked.
  }
  const system = matchMedia("(prefers-color-scheme: dark)");
  function apply() {
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : system.matches;
    root.classList.toggle("dark", dark);
    document.querySelector('meta[name="theme-color"]').content = dark ? "#16191a" : "#ffffff";
  }
  apply();
  system.addEventListener("change", apply);
  new MutationObserver(apply).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
})();
