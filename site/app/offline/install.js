let deferred;
const subscribers = new Set();
const standalone = window.matchMedia("(display-mode: standalone)");
let installed = standalone.matches || navigator.standalone === true;
const ios =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const mobile = ios || /Android/i.test(navigator.userAgent);

function state() {
  let instructions = "Open the browser menu and choose Install app or Add to Home Screen.";
  if (ios) {
    instructions = "In Safari, tap Share, choose Add to Home Screen, then tap Add.";
  }
  if (installed) instructions = "";
  return { installed, available: !!deferred && !installed, ios, mobile, instructions };
}

function notify() {
  for (const listener of subscribers) listener(state());
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferred = event;
  notify();
});
window.addEventListener("appinstalled", () => {
  installed = true;
  deferred = undefined;
  notify();
});
standalone.addEventListener("change", () => {
  installed = standalone.matches || navigator.standalone === true;
  notify();
});

export function observeInstall(listener) {
  subscribers.add(listener);
  listener(state());
  return () => subscribers.delete(listener);
}

// Must be called directly from a click. A deferred prompt is single-use.
export async function promptInstall() {
  if (installed || !deferred) return false;
  const prompt = deferred;
  deferred = undefined;
  try {
    await prompt.prompt();
    return (await prompt.userChoice).outcome === "accepted";
  } finally {
    notify();
  }
}

export async function requestPersistence() {
  try {
    if (await navigator.storage?.persisted?.()) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    // Private storage or a denied request should not prevent a download.
    return false;
  }
}
