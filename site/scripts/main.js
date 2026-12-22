import { setupDemo } from "./demo/controller.js";
import { setupEnlargement } from "./enlargement.js";
import { setupFieldCarousel } from "./field-carousel.js";
import { setupTabs } from "./tabs.js";

const systemMotion = matchMedia("(prefers-reduced-motion: reduce)");
const checkbox = document.getElementById("reduce");
let userPreference = checkbox.checked;

function prefersReducedMotion() {
  return systemMotion.matches || userPreference;
}

function syncMotion() {
  checkbox.checked = prefersReducedMotion();
  checkbox.disabled = systemMotion.matches;
  document.body.classList.toggle("reduce-motion", prefersReducedMotion());
}

syncMotion();
const refreshDemo = setupDemo(prefersReducedMotion);
setupTabs(document.getElementById("modes"));
setupTabs(document.getElementById("chatgpt-example"));
setupFieldCarousel(document.getElementById("scan-examples"));
setupEnlargement(document.getElementById("enlargement"));

function motionChanged() {
  syncMotion();
  refreshDemo();
}

systemMotion.addEventListener("change", motionChanged);
checkbox.addEventListener("change", () => {
  userPreference = checkbox.checked;
  motionChanged();
});
