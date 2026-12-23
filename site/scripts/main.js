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

// Set data-app-store-url on the iPhone section once the listing is live.
// Until then both calls to action lead to the in-page availability notice.
const store = document.querySelector(".store");
const appStoreUrl = store.dataset.appStoreUrl?.trim();
if (appStoreUrl?.startsWith("https://")) {
  const download = document.querySelector(".download");
  download.href = appStoreUrl;
  download.target = "_blank";
  download.rel = "external noopener noreferrer";
  download.setAttribute("aria-describedby", "new-tab");
  for (const slot of document.querySelectorAll(".download-row, .store-action")) {
    slot.replaceChildren(download.cloneNode(true));
  }
}

// Without JavaScript the navigation remains available in the header.
const menu = document.querySelector(".menu");
const navigation = document.getElementById("navigation");
function showMenu(open) {
  menu.setAttribute("aria-expanded", String(open));
  menu.querySelector("span").textContent = open ? "Close" : "Menu";
}
if (navigation.matches(":target")) showMenu(true);
menu.hidden = false;
menu.addEventListener("click", () => showMenu(menu.getAttribute("aria-expanded") !== "true"));
navigation.addEventListener("click", (event) => {
  const link = event.target.closest("a");
  if (!link || menu.getAttribute("aria-expanded") !== "true") return;
  showMenu(false);
  if (link.target === "_blank") menu.focus({ preventScroll: true });
});
menu.closest("header").addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    showMenu(false);
    menu.focus();
  }
});
