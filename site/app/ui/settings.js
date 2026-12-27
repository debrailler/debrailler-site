import { languages, getStatus } from "../reader.js";
import { locale, setLanguage, t } from "./language.js";

const el = (id) => document.getElementById(id);
const dialog = el("settings");
const entries = [...dialog.querySelectorAll("[data-pack]")];
const storageKey = "debrailler.reader";
const root = document.documentElement;

function read() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) || {};
  } catch {
    return {};
  }
}

const saved = read();
const browserCode =
  languages.find(({ lang }) => lang === navigator.language.split("-")[0]) ||
  languages.find(({ id }) => id === "englishUncontracted") ||
  languages[0];
const defaults = {
  reader: saved.reader === "signs" ? "signs" : "document",
  // A legacy Auto preference starts with its previous browser-language fallback.
  code: languages.some(({ id }) => id === saved.code) ? saved.code : browserCode.id,
  // Older saves record "unknown" for both an untouched field and an explicit
  // Not set. Respect either because changing the side changes recognition.
  side: ["single", "double", "unknown"].includes(saved.side) ? saved.side : "single",
  theme: root.dataset.theme || "system",
  reduce: root.classList.contains("reduce-motion"),
  language: ["en", "de", "ru", "zh"].includes(saved.language) ? saved.language : "system",
};

function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(defaults));
    el("save-warning").hidden = true;
  } catch {
    el("save-warning").hidden = false;
  }
}

export function applyDefaults(keepReader = false) {
  if (!keepReader)
    document.querySelector('input[name=reader][value="' + defaults.reader + '"]').checked = true;
  el("code").value = defaults.code;
  el("page-side").value = defaults.side;
}

export function megabytes(bytes) {
  return new Intl.NumberFormat(locale(), {
    style: "unit",
    unit: "megabyte",
    unitDisplay: "short",
  }).format(Math.ceil(bytes / 1000000));
}

let revision = 0;
export async function refreshStorage(locked, origin) {
  if (!dialog.open) return;
  const id = ++revision;
  el("storage-lock").hidden = !locked;
  await Promise.all(
    entries.map(async (entry) => {
      const mode = entry.dataset.pack;
      const button = entry.querySelector("button");
      const upgrade = entry.querySelector("[data-accelerate]");
      upgrade?.remove();
      button.hidden = locked;
      button.disabled = true;
      const info = await getStatus(mode).catch(() => null);
      if (id !== revision || !dialog.open) return;
      const state = el(mode + "-state");
      const remove = info?.ready;
      let message = t("Unavailable");
      if (info) {
        const remaining = info.bytes - info.cachedBytes;
        message = info.ready
          ? t("Ready offline")
          : t("{size} remaining", { size: megabytes(remaining) });
      }
      if (state.textContent !== message) state.textContent = message;
      const offline = !navigator.onLine && !remove && !info?.canPrepare;
      if (offline && info) state.textContent = t("Reconnect to download.");
      button.disabled = !info || offline;
      button.dataset.action = remove ? "remove" : "download";
      const setup = info?.canPrepare ? "Finish setup" : "Download";
      button.textContent = t(remove ? "Remove" : setup);
      button.setAttribute(
        "aria-label",
        button.textContent + " " + t(mode === "document" ? "Document" : "Signs"),
      );
      // Allow a compatible older installation to opt into the newer GPU
      // runtime or FP16 weights without deleting its working reader.
      if (!locked && remove && (info.variant !== "jspi" || !info.fp16) && navigator.gpu) {
        const plan = await getStatus(mode, { backend: "webgpu" }).catch(() => null);
        if (id !== revision || !dialog.open) return;
        if (
          plan?.backend === "webgpu" &&
          (plan.variant !== info.variant || (plan.fp16 && !info.fp16))
        ) {
          const update = document.createElement("button");
          update.type = "button";
          update.disabled = !navigator.onLine && plan.bytes > plan.cachedBytes;
          update.dataset.accelerate = plan.variant;
          const size = megabytes(plan.bytes - plan.cachedBytes);
          const name = t(mode === "document" ? "Document" : "Signs");
          update.textContent = t("Update acceleration ({size})", { size });
          update.setAttribute("aria-label", update.textContent + " " + name);
          update.setAttribute("aria-describedby", state.id);
          entry.append(update);
        }
      }
      if (
        (origin === button || (upgrade && origin === upgrade)) &&
        (document.activeElement === document.body || document.activeElement === dialog)
      )
        button.focus({ preventScroll: true });
    }),
  );
}

export function setupSettings({ hasPhoto, onDefaults, onLanguage, manage }) {
  const reader = el("default-reader");
  const code = el("default-code");
  const side = el("default-side");
  side.value = defaults.side;
  const language = el("language");
  const motion = el("reduce");
  reader.value = defaults.reader;
  language.value = defaults.language;
  motion.checked = defaults.reduce;
  dialog.querySelector('[name=theme][value="' + defaults.theme + '"]').checked = true;
  for (const { id, label } of languages) {
    code.add(new Option(label, id));
    el("code").add(new Option(label, id));
  }
  code.value = defaults.code;
  setLanguage(defaults.language);
  applyDefaults();

  dialog.addEventListener("change", ({ target }) => {
    if (target === reader || target === code || target === side) {
      defaults.reader = reader.value;
      defaults.code = code.value;
      defaults.side = side.value;
      onDefaults(target === reader);
    } else if (target === language) {
      defaults.language = language.value;
      setLanguage(defaults.language);
      onLanguage();
      refreshStorage(hasPhoto());
    } else if (target === motion) {
      defaults.reduce = motion.checked;
      root.classList.toggle("reduce-motion", defaults.reduce);
    } else if (target.name === "theme") {
      defaults.theme = target.value;
      if (defaults.theme === "system") delete root.dataset.theme;
      else root.dataset.theme = defaults.theme;
    } else return;
    persist();
  });
  for (const entry of entries) {
    entry.addEventListener("click", ({ target }) => {
      const button = target.closest("button");
      if (!button || button.disabled) return;
      el("storage-error").textContent = "";
      manage(entry.dataset.pack, button.dataset.action, button.dataset.accelerate);
    });
  }

  setupPanel(dialog, el("preferences"), [el("back")], () => {
    el("storage-error").textContent = "";
    refreshStorage(hasPhoto());
  });
  setupPanel(el("guide"), el("open-guide"), [el("close-guide"), el("guide-done")]);
}

// Native backdrops retarget events to their dialog, as does a click on
// padding or a scrollbar. Only dismiss a tap that began and ended outside.
export function onBackdrop(panel, close = () => panel.close()) {
  let start;
  function outside(event) {
    if (event.target !== panel) return false;
    const { left, top, right, bottom } = panel.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    return x < left || x >= right || y < top || y >= bottom;
  }
  panel.addEventListener("pointerdown", (event) => {
    start = event.isPrimary && event.button === 0 && outside(event) ? event : null;
  });
  panel.addEventListener("pointercancel", () => (start = null));
  panel.addEventListener("click", (event) => {
    const down = start;
    start = null;
    if (!down || !outside(event)) return;
    if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < 10) close();
  });
}

// Back, gesture navigation and Escape must leave the current scan intact.
function setupPanel(panel, trigger, backButtons, onOpen) {
  const hash = "#" + panel.id;
  function sync() {
    if (location.hash === hash) {
      if (panel.open) return;
      panel.showModal();
      panel.scrollTop = 0;
      onOpen?.();
    } else if (panel.open) {
      panel.close();
      trigger.focus({ preventScroll: true });
    }
  }
  function back() {
    if (history.state?.readerPanel === panel.id) history.back();
    else {
      history.replaceState(null, "", location.pathname + location.search);
      sync();
    }
  }
  trigger.addEventListener("click", () => {
    history.pushState({ readerPanel: panel.id }, "", hash);
    sync();
  });
  onBackdrop(panel, back);
  for (const button of backButtons) button.addEventListener("click", back);
  panel.addEventListener("cancel", (event) => {
    event.preventDefault();
    back();
  });
  window.addEventListener("popstate", sync);
  sync();
}
