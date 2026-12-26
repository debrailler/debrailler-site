import {
  clear,
  dispose,
  getStatus,
  languages,
  prepare,
  recognize,
  translateResult,
  suggestCode,
} from "../reader.js";
import { observeInstall, promptInstall, requestPersistence } from "../offline/index.js";
import { t } from "./language.js";
import { setupSettings, applyDefaults, refreshStorage, megabytes } from "./settings.js";
import { setupCamera } from "./camera.js";
import { findEdges, stopEdges, photoOptions, preview, resetPreview, selectMode } from "./photo.js";

const el = (id) => document.getElementById(id);
const code = el("code");
const title = el("title");
const status = el("status");
const error = el("error");
const progress = document.querySelector("progress");
const mode = el("mode");
const scan = el("scan");

let reader = mode.querySelector(":checked").value;
let photo;
let result;
let task;
let check = 0;
let ready = false;
let translation = 0;
let pendingReader = false;

const readerName = (mode = reader) => t(mode === "document" ? "Document" : "Signs");
const selectedCode = () =>
  languages.find((language) => language.id === (result?.language || code.value));
const busy = el("busy");
const settings = el("settings");

function show(element, visible) {
  el(element).hidden = !visible;
}

function announce(message) {
  const output = task ? el("phase") : status;
  if (output.textContent !== message) output.textContent = message;
}

function problem(message) {
  announce("");
  const output = settings.open ? el("storage-error") : error;
  output.textContent = message;
  if (!settings.open) error.focus();
}

function updateMode() {
  selectMode(reader);
  el("reader").dataset.mode = reader;
  show("page-type", reader === "document" && !!photo && !result);
}

function controls(moveFocus = false) {
  const start = !photo;
  const review = photo && !result;
  const finished = !!result;
  let heading = t(start ? "Read Braille" : "Check your photo");
  if (finished) heading = t("Translation");
  if (title.textContent !== heading) title.textContent = heading;
  show("mode", !finished);
  show("hint", start);
  show("visual", !finished);
  show("art", start);
  show("review", review);
  show("capture", start);
  show("translation", !start);
  show("scan", review);
  show("page-type", review && reader === "document");
  show("retake", review);
  show("pack", !finished);
  el("reader").dataset.view = review ? "review" : "read";
  show("result", finished);
  show("next", finished);
  renderSuggestion();
  if (moveFocus) title.focus();
}

function renderSuggestion() {
  const suggested = languages.find(({ id }) => id === result?.suggestion);
  const accepted = suggested && suggested.id === result.language;
  show("suggestion", !!suggested);
  show("suggest", !!suggested && !accepted);
  show("dismiss-suggestion", !!suggested && !accepted);
  show("accepted-code", !!accepted);
  if (!suggested) return;
  const action = accepted ? "Using {code}" : "Switch to {code}";
  const label = t(action, { code: t(suggested.label) });
  const target = el(accepted ? "accepted-code" : "suggest");
  if (target.textContent !== label) target.textContent = label;
}

// Match the native result view. A delayed check can only offer an alternative
// for the exact translation that requested it. Never reopen a dismissed hint.
async function checkSuggestion() {
  const scan = result;
  const id = translation;
  if (!scan || scan.dismissed) return;
  const alternative = await suggestCode(scan.cells, scan.language).catch(() => null);
  if (id !== translation || result !== scan || !alternative || alternative === scan.language)
    return;
  scan.suggestion = alternative;
  renderSuggestion();
}

// A forced reload can leave this tab outside the previous worker's control.
// It is safe to resume only once the new worker takes over and checks the pack.
function resumeUpdate() {
  if (!task && !result) {
    refreshPack();
    refreshStorage(!!photo);
  }
}

async function unavailable() {
  const workers = navigator.serviceWorker;
  if (!workers || workers.controller) return null;
  const registration = await workers.getRegistration().catch(() => null);
  if (workers.controller) return getStatus(reader).catch(() => null);
  if (registration?.waiting) return { waiting: true };
  return null;
}

function setPack(info) {
  if (info?.waiting && !navigator.serviceWorker.controller) {
    ready = false;
    scan.disabled = true;
    scan.textContent = t("Translate");
    show("prepare", false);
    show("remove", false);
    el("readiness").textContent = t(
      "Update waiting. Finish your scans and close other reader tabs.",
    );
    navigator.serviceWorker.addEventListener("controllerchange", resumeUpdate, { once: true });
    return;
  }
  scan.disabled = false;
  ready = Boolean(info?.ready);
  const bytes = info?.bytes - (info?.cachedBytes || 0);
  const amount = bytes > 0 ? " · " + megabytes(bytes) : "";
  const name = readerName();
  let message = t("{name} reader", { name }) + amount;
  if (ready) message = t("{name} reader ready offline", { name });
  else if (!window.isSecureContext || !navigator.serviceWorker || !window.caches)
    message = t("Use a secure connection and allow browser storage.");
  else if (!info) message = t("Reader unavailable. Reconnect and retry.");
  else if (!navigator.onLine)
    message = t("{name} reader needs a connection to download.", { name });
  if (el("readiness").textContent !== message) el("readiness").textContent = message;
  el("prepare").textContent = info ? t("Download") : t("Retry");
  show("prepare", !ready && !photo);
  show("remove", !photo && (ready || info?.removable));
  scan.textContent = ready ? t("Translate page") : t("Download & translate");
  if (ready && reader === "signs") scan.textContent = t("Translate sign");
}

async function refreshPack() {
  const id = ++check;
  scan.disabled = true;
  // Keep labels stable during quick Cache Storage checks, including tab resume.
  const pack = el("pack");
  pack.setAttribute("aria-busy", "true");
  if (photo) {
    show("prepare", false);
    show("remove", false);
  }
  const pending = setTimeout(() => {
    if (id !== check) return;
    pack.dataset.checking = "true";
    el("readiness").textContent = t("Checking reader…");
    scan.textContent = t("Translate");
  }, 150);
  const info = await getStatus(reader).catch(unavailable);
  clearTimeout(pending);
  if (id === check) {
    setPack(info);
    delete pack.dataset.checking;
    pack.removeAttribute("aria-busy");
  }
}

function changeReader() {
  reader = mode.querySelector(":checked").value;
  ready = false;
  status.textContent = error.textContent = "";
  updateMode();
  refreshPack();
}

function report({ phase, loaded, total }) {
  if (!task || task.signal.aborted) return;
  const labels = {
    download: "Downloading reader…",
    verify: "Checking reader…",
    prepare: "Preparing reader…",
    load: "Loading reader…",
    decode: "Reading Braille cells…",
    translate: "Translating…",
    inference: "Finding raised dots…",
  };
  announce(t(labels[phase] || "Reading photo…"));
  if (total > 0 && loaded > 0) {
    progress.max = total;
    progress.value = loaded;
  } else progress.removeAttribute("value");
}

async function run(message, operation, fallback, cancellable = true) {
  if (task) return;
  const current = new AbortController();
  const origin = settings.open ? document.activeElement : null;
  task = current;
  ++check;
  error.textContent = "";
  announce(t(message));
  progress.removeAttribute("value");
  el("preferences").disabled = true;
  el("open-guide").disabled = true;
  document.querySelector("main").inert = true;
  scan.disabled = true;
  show("cancel", cancellable);
  // Fast local operations should never flash a loading screen.
  const showProgress = setTimeout(() => {
    busy.showModal();
    if (cancellable) el("cancel").focus();
  }, 120);
  const patience = setTimeout(() => show("patience", true), 10000);
  let failure;
  try {
    await operation(current.signal);
    if (!current.signal.aborted) announce("");
  } catch (reason) {
    if (!current.signal.aborted) {
      failure =
        reason.name === "QuotaExceededError"
          ? "There isn’t enough space. Free some storage or remove the other reader and retry."
          : fallback(reason);
    }
  } finally {
    clearTimeout(patience);
    clearTimeout(showProgress);
    show("patience", false);
    if (task === current) {
      task = null;
      busy.close();
      el("preferences").disabled = false;
      el("open-guide").disabled = false;
      document.querySelector("main").inert = false;
      controls(!settings.open);
      if (current.signal.aborted) announce(t("Cancelled."));
      if (failure) problem(t(failure));
      refreshStorage(!!photo, origin);
      if (!result) refreshPack();
    }
  }
}

function cancel() {
  task?.abort();
  announce(t("Cancelling…"));
}

function discardPhoto() {
  ++translation;
  result = photo = null;
  resetCopies();
  resetPreview();
  el("text").textContent = el("cells").textContent = "";
  el("raw").open = false;
  status.textContent = error.textContent = el("feedback").textContent = "";
}

function newScan() {
  discardPhoto();
  applyDefaults(!pendingReader);
  pendingReader = false;
  changeReader();
  controls(true);
}

function openPhoto(file) {
  if (!file || task) return;
  // A second picker result can also arrive without using the Retake button.
  if (photo) discardPhoto();
  run(
    "Opening photo…",
    async (signal) => {
      await preview(file, signal);
      if (signal.aborted) resetPreview();
      else {
        photo = file;
        findEdges();
      }
    },
    (reason) =>
      reason instanceof Error ? reason.message : "Couldn’t open this photo. Try a JPEG or PNG.",
  );
}

for (const [action, input] of [
  ["take", "camera"],
  ["import", "file"],
]) {
  el(action).addEventListener("click", () => el(input).click());
  el(input).addEventListener("change", (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    openPhoto(file);
  });
}

function displayText(text) {
  el("print").inert = false;
  el("print").removeAttribute("aria-busy");
  el("text").textContent = text || "";
  el("text").lang = selectedCode()?.lang || "und";
  show("print", !!text);
  if (!text) {
    el("raw").open = true;
    el("feedback").classList.remove("sr");
    el("feedback").textContent = t(
      "No print translation. Try another Braille code or copy the raw cells.",
    );
  }
}

function scanPhoto() {
  if (task || !el("corners").hidden) return;
  stopEdges();
  if (!ready) requestPersistence();
  const options = photoOptions();
  run(
    "Preparing reader…",
    async (signal) => {
      if (!ready) {
        await prepare(reader, { signal, onProgress: report });
        signal.throwIfAborted();
        ready = true;
      }
      const output = await recognize(reader, photo, {
        ...options,
        signal,
        onProgress: report,
        language: code.value,
        ...(reader === "document" ? { side: el("page-side").value } : {}),
      });
      if (signal.aborted) return;
      if (!/[\u2801-\u28ff]/u.test(output.cells)) throw new Error("empty");
      result = output;
      el("cells").textContent = output.cells;
      el("feedback").textContent = "";
      displayText(output.text);
      checkSuggestion();
    },
    (reason) => {
      if (reason.message === "empty" || reason.message?.startsWith("No Braille"))
        return "No Braille found. Check the reader, rotation and lighting, then try again.";
      if (!ready || reason.message?.startsWith("Download the reader"))
        return "Couldn’t load the reader. Check your connection and storage, then retry.";
      return "Couldn’t read this photo. Check the framing or try a smaller photo.";
    },
  );
}

async function changeCode() {
  if (!result) return;
  const id = ++translation;
  const cells = result.cells;
  resetCopies();
  const output = el("print");
  output.inert = true;
  output.setAttribute("aria-busy", "true");
  el("feedback").classList.add("sr");
  el("feedback").textContent = t("Translating…");
  const choice = code.value;
  const next = await translateResult(cells, choice).catch(() => null);
  if (id !== translation) return;
  result = {
    ...result,
    language: choice,
    suggestion: next?.text && result.suggestion === choice ? choice : null,
    text: next?.text,
  };
  el("feedback").textContent = next?.text
    ? t("Translated using {code}.", { code: t(selectedCode().label) })
    : "";
  displayText(next?.text);
  controls();
  checkSuggestion();
}

const copyTimers = new Map();
function resetCopies() {
  for (const [button, timer] of copyTimers) {
    clearTimeout(timer);
    delete button.dataset.copied;
  }
  copyTimers.clear();
  el("copy-feedback").textContent = "";
}

function copied(button) {
  clearTimeout(copyTimers.get(button));
  if (button.dataset.copied) {
    // Restart the checkmark on repeated successful copies without a layout read.
    const checkmark = button.querySelector("svg > path");
    checkmark.replaceWith(checkmark.cloneNode());
  }
  button.dataset.copied = "true";
  const message = button.dataset.copy === "text" ? t("Text copied.") : t("Braille copied.");
  el("copy-feedback").replaceChildren(document.createTextNode(message));
  copyTimers.set(
    button,
    setTimeout(() => {
      delete button.dataset.copied;
      copyTimers.delete(button);
    }, 1100),
  );
}

for (const button of document.querySelectorAll("[data-copy], [data-share]")) {
  const share = button.dataset.share;
  button.hidden = !!share && !navigator.share;
  let attempt = 0;
  button.addEventListener("click", async () => {
    const ticket = ++attempt;
    const source = el(share || button.dataset.copy);
    const text = source.textContent;
    const id = translation;
    try {
      if (share) await navigator.share({ text });
      else await navigator.clipboard.writeText(text);
      if (id !== translation || ticket !== attempt) return;
      el("feedback").classList.add("sr");
      el("feedback").textContent = share ? t("Shared.") : "";
      if (!share) copied(button);
    } catch (reason) {
      if (id !== translation || ticket !== attempt || reason.name === "AbortError") return;
      delete button.dataset.copied;
      el("copy-feedback").textContent = "";
      el("feedback").classList.remove("sr");
      if (share) el("feedback").textContent = t("Couldn’t share. Try copying instead.");
      else {
        window.getSelection().selectAllChildren(source);
        el("feedback").textContent = t("Text selected. Use your device’s Copy command.");
      }
    }
  });
}

let updateInstall;
function setupInstall() {
  const dialog = el("instructions");
  const button = el("install");
  let native = false;
  observeInstall(({ available, installed, ios, instructions }) => {
    native = available;
    button.hidden = installed;
    updateInstall = () => {
      const mobile = ios || /Android/.test(navigator.userAgent);
      button.querySelector("span").textContent = t(mobile ? "Add to Home Screen" : "Install app");
      el("steps").textContent = t(instructions);
    };
    updateInstall();
    if (installed) dialog.close();
  });
  button.addEventListener("click", async () => {
    if (native) {
      try {
        if (await promptInstall()) button.hidden = true;
        return;
      } catch {
        // Fall back to the browser’s own menu when its one-shot prompt expires.
      }
    }
    dialog.showModal();
  });
  el("close-install").addEventListener("click", () => dialog.close());
}

mode.addEventListener("change", () => {
  dispose();
  changeReader();
});
el("cancel").addEventListener("click", cancel);
busy.addEventListener("cancel", (event) => {
  event.preventDefault();
  if (!el("cancel").hidden) cancel();
});

let removal;
function manage(target, action, acceleration) {
  if (task || photo) return;
  if (action === "remove") {
    removal = target;
    el("confirm-title").textContent = t("Remove {name} reader?", { name: readerName(target) });
    el("confirm").showModal();
    return;
  }
  requestPersistence();
  run(
    "Preparing reader…",
    async (signal) => {
      const result = await prepare(target, {
        onProgress: report,
        signal,
        backend: acceleration ? "webgpu" : "auto",
      });
      if (acceleration && result.variant !== acceleration)
        throw new Error("Acceleration unavailable");
    },
    () =>
      acceleration
        ? "Couldn’t update acceleration. Check the connection and try again."
        : "Couldn’t download the reader. Check your connection and available storage, then retry.",
  );
}
for (const [id, action] of [
  ["prepare", "download"],
  ["remove", "remove"],
]) {
  el(id).addEventListener("click", () => {
    if (!el("pack").hasAttribute("aria-busy")) manage(reader, action);
  });
}
el("keep").addEventListener("click", () => el("confirm").close());
el("delete").addEventListener("click", () => {
  el("confirm").close();
  run(
    "Removing reader…",
    () => clear(removal),
    () => "Couldn’t remove the reader. Try again.",
    false,
  );
});
el("retake").addEventListener("click", newScan);
el("again").addEventListener("click", newScan);
el("edit").addEventListener("click", () => {
  ++translation;
  result = null;
  resetCopies();
  controls(true);
  refreshPack();
});
scan.addEventListener("click", scanPhoto);
code.addEventListener("change", changeCode);
el("suggest").addEventListener("click", () => {
  if (!result?.suggestion || result.suggestion === code.value) return;
  code.value = result.suggestion;
  code.focus();
  changeCode();
});

el("dismiss-suggestion").addEventListener("click", () => {
  if (!result) return;
  result.dismissed = true;
  result.suggestion = null;
  code.focus();
  renderSuggestion();
});

setupSettings({
  hasPhoto: () => !!photo,
  onDefaults(readerChanged) {
    if (photo) {
      pendingReader ||= readerChanged;
      return;
    }
    applyDefaults(!readerChanged);
    if (reader !== mode.querySelector(":checked").value) {
      dispose();
      changeReader();
    }
  },
  onLanguage() {
    updateInstall?.();
    status.textContent = error.textContent = el("feedback").textContent = "";
    controls();
    if (!result) refreshPack();
  },
  manage,
});
setupCamera(openPhoto, problem);
setupInstall();
document.querySelector(".brand").addEventListener("click", (event) => {
  if (photo || !navigator.onLine) {
    event.preventDefault();
    title.focus();
  }
});
show("startup", false);
show("reader", true);
changeReader();
controls();
for (const event of ["online", "offline", "pageshow"])
  window.addEventListener(event, (e) => {
    if (event === "pageshow" && !e.persisted) return;
    if (!task && !result) refreshPack();
    refreshStorage(!!photo);
  });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopEdges();
  else if (!task && !result) {
    if (photo) findEdges();
    refreshPack();
  }
});
window.addEventListener("pagehide", () => {
  task?.abort();
  stopEdges();
  dispose();
  // Back/forward cache can keep the document alive after navigation.
  discardPhoto();
  controls();
});
