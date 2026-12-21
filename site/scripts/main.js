import { setupDemo } from "./demo/controller.js";
import { setupExamples } from "./examples.js";
import { setupFieldCarousel } from "./field-carousel.js";
import { setupWalkthrough } from "./walkthrough.js";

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
const refreshWalkthrough = setupWalkthrough(document.getElementById("modes"), prefersReducedMotion);
setupExamples(document.getElementById("chatgpt-example"));
setupFieldCarousel(document.getElementById("scan-examples"));

function motionChanged() {
  syncMotion();
  refreshDemo();
  refreshWalkthrough();
}

systemMotion.addEventListener("change", motionChanged);
checkbox.addEventListener("change", () => {
  userPreference = checkbox.checked;
  motionChanged();
});
