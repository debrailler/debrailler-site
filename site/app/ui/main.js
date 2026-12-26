import { clear, dispose, getStatus, languages, prepare, recognize, translate } from "../reader.js";
import { observeInstall, promptInstall, requestPersistence } from "../offline/index.js";
import { setupCamera } from "./camera.js";
import { photoOptions, preview, resetPreview, selectMode } from "./photo.js";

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

const readerName = () => (reader === "document" ? "Document" : "Signs");
const selectedCode = () => languages.find((language) => language.id === code.value);

function show(element, visible) {
  el(element).hidden = !visible;
}

function announce(message) {
  if (status.textContent !== message) status.textContent = message;
}

function problem(message) {
  announce("");
  error.textContent = message;
  error.focus();
}

// Decorative embossed paper and sign in the empty view.
function illustrate() {
  const page = reader === "document";
  const lines = page ? ["⠗⠑⠁⠙", "⠃⠗⠁⠊⠇⠇⠑", "⠃⠽", "⠞⠕⠥⠉⠓"] : ["⠼⠁⠁⠃"];
  const dots = el("dots");
  dots.replaceChildren();
  lines.forEach((line, row) => {
    Array.from(line).forEach((cell, column) => {
      for (let bit = 0; bit < 6; bit++) {
        if (!(cell.charCodeAt(0) & (1 << bit))) continue;
        const dot = document.createElement("i");
        dot.style.left = ((column * 2.5 + Math.floor(bit / 3)) / (page ? 17 : 9.5)) * 100 + "%";
        dot.style.top = ((row * 4 + (bit % 3)) / (page ? 15 : 3)) * 100 + "%";
        dots.append(dot);
      }
    });
  });
}

function updateMode() {
  selectMode(reader);
  el("reader").dataset.mode = reader;
  const page = reader === "document";
  el("hint").textContent = page
    ? "Frame the whole embossed page. Light from one side helps the dots stand out."
    : "Move close to the sign or packaging. Keep the whole line of dots in focus.";
  illustrate();
}

function controls(moveFocus = false) {
  const start = !photo;
  const review = photo && !result;
  const finished = !!result;
  title.textContent = start ? "Read Braille" : "Check your photo";
  if (finished) title.textContent = "Translation";
  show("mode", !finished);
  show("hint", start);
  show("visual", !finished);
  show("art", start);
  show("review", review);
  show("capture", start);
  show("translation", !start);
  show("scan", review);
  show("retake", review);
  show("pack", !finished);
  el("reader").dataset.view = review ? "review" : "read";
  show("result", finished);
  show("next", finished);
  show("suggest", finished && result.suggestion && result.suggestion !== code.value);
  if (moveFocus) title.focus();
}

function size(bytes) {
  return Math.ceil(bytes / 1000000) + " MB";
}

function setPack(info) {
  scan.disabled = false;
  ready = Boolean(info?.ready);
  const bytes = info?.bytes - (info?.cachedBytes || 0);
  const amount = bytes > 0 ? " · " + size(bytes) : "";
  let message = readerName() + " reader";
  if (ready) message += " ready offline";
  else if (!window.isSecureContext || !navigator.serviceWorker || !window.caches)
    message += " needs a secure connection and browser storage.";
  else if (!info) message += " unavailable. Reconnect and retry.";
  else if (!navigator.onLine) message += " needs a connection to download.";
  else message += amount;
  el("readiness").textContent = message;
  el("prepare").textContent = info ? "Download" : "Retry";
  show("prepare", !ready && !photo);
  show("remove", !photo && (ready || info?.removable));
  scan.textContent = ready ? "Translate page" : "Download & translate";
  if (ready && reader === "signs") scan.textContent = "Translate sign";
}

async function refreshPack() {
  const id = ++check;
  scan.disabled = true;
  show("prepare", false);
  show("remove", false);
  const info = await getStatus(reader).catch(() => null);
  if (id === check) setPack(info);
}

function changeReader() {
  reader = mode.querySelector(":checked").value;
  ready = false;
  status.textContent = error.textContent = "";
  el("readiness").textContent = "Checking " + readerName() + " reader…";
  scan.textContent = "Translate";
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
  announce(labels[phase] || "Reading photo…");
  if (total > 0 && loaded > 0) {
    progress.max = total;
    progress.value = loaded;
  } else progress.removeAttribute("value");
}

async function run(message, operation, fallback, cancellable = true) {
  if (task) return;
  const current = new AbortController();
  task = current;
  ++check;
  error.textContent = "";
  announce(message);
  progress.removeAttribute("value");
  show("busy", true);
  show("cancel", cancellable);
  ["mode", "hint", "visual", "actions", "result"].forEach((id) => show(id, false));
  if (cancellable) el("cancel").focus();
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
    show("patience", false);
    if (task === current) {
      task = null;
      show("busy", false);
      show("actions", true);
      controls(true);
      if (current.signal.aborted) announce("Cancelled.");
      if (failure) problem(failure);
      if (!result) refreshPack();
    }
  }
}

function cancel() {
  task?.abort();
  announce("Cancelling…");
}

function discardPhoto() {
  ++translation;
  result = photo = null;
  resetPreview();
  el("text").textContent = el("cells").textContent = "";
  el("raw").open = false;
  status.textContent = error.textContent = el("feedback").textContent = "";
}

function newScan() {
  discardPhoto();
  controls(true);
  refreshPack();
}

function openPhoto(file) {
  if (!file || task) return;
  run(
    "Opening photo…",
    async (signal) => {
      await preview(file, signal);
      if (signal.aborted) resetPreview();
      else photo = file;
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
  el("text").textContent = text || "";
  el("text").lang = selectedCode().lang;
  show("print", !!text);
  if (!text) {
    el("raw").open = true;
    el("feedback").textContent =
      "No print translation. Try another Braille code or copy the raw cells.";
  }
}

function scanPhoto() {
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
      });
      if (signal.aborted) return;
      if (!/[\u2801-\u28ff]/u.test(output.cells)) throw new Error("empty");
      result = output;
      el("cells").textContent = output.cells;
      el("feedback").textContent = "";
      displayText(output.text);
      const suggestion = languages.find(({ id }) => id === output.suggestion);
      if (suggestion) el("suggest").textContent = "Try " + suggestion.label;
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
  show("suggest", false);
  show("print", false);
  el("feedback").textContent = "Translating…";
  const text = await translate(cells, code.value).catch(() => "");
  if (id !== translation) return;
  el("feedback").textContent = text ? "Translated using " + selectedCode().label + "." : "";
  displayText(text);
}

for (const button of document.querySelectorAll("[data-copy], [data-share]")) {
  const share = button.dataset.share;
  button.hidden = !!share && !navigator.share;
  button.addEventListener("click", async () => {
    const source = el(share || button.dataset.copy);
    const text = source.textContent;
    const id = translation;
    try {
      if (share) await navigator.share({ text });
      else await navigator.clipboard.writeText(text);
      if (id === translation) el("feedback").textContent = share ? "Shared." : "Copied.";
    } catch (reason) {
      if (id !== translation || reason.name === "AbortError") return;
      if (share) el("feedback").textContent = "Couldn’t share. Try copying instead.";
      else {
        window.getSelection().selectAllChildren(source);
        el("feedback").textContent = "Text selected. Use your device’s Copy command.";
      }
    }
  });
}

function setupInstall() {
  const dialog = el("instructions");
  const button = el("install");
  let native = false;
  observeInstall(({ available, installed, ios, instructions }) => {
    native = available;
    button.hidden = installed;
    button.querySelector("span").textContent =
      ios || /Android/.test(navigator.userAgent) ? "Add to Home Screen" : "Install app";
    el("steps").textContent = instructions;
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
el("prepare").addEventListener("click", () => {
  requestPersistence();
  run(
    "Preparing reader…",
    (signal) => prepare(reader, { onProgress: report, signal }),
    () => "Couldn’t download the reader. Check your connection and available storage, then retry.",
  );
});
el("remove").addEventListener("click", () => el("confirm").showModal());
el("keep").addEventListener("click", () => el("confirm").close());
el("delete").addEventListener("click", () => {
  el("confirm").close();
  run(
    "Removing reader…",
    () => clear(reader),
    () => "Couldn’t remove the reader. Try again.",
    false,
  );
});
el("retake").addEventListener("click", newScan);
el("again").addEventListener("click", newScan);
el("edit").addEventListener("click", () => {
  ++translation;
  result = null;
  controls(true);
  refreshPack();
});
scan.addEventListener("click", scanPhoto);
code.addEventListener("change", changeCode);
el("suggest").addEventListener("click", () => {
  code.value = result.suggestion;
  code.focus();
  changeCode();
});

for (const { id, label } of languages) code.add(new Option(label, id));
const locale = navigator.language.split("-")[0];
const preferred =
  languages.find(({ lang }) => lang === locale) ||
  languages.find(({ id }) => id === "englishUncontracted");
if (preferred) code.value = preferred.id;
setupCamera(openPhoto, problem);
setupInstall();
show("startup", false);
show("reader", true);
changeReader();
controls();
for (const event of ["online", "offline", "pageshow"])
  window.addEventListener(event, (e) => {
    if (event === "pageshow" && !e.persisted) return;
    if (!task && !result) refreshPack();
  });
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !task && !result) refreshPack();
});
window.addEventListener("pagehide", () => {
  task?.abort();
  dispose();
  // Back/forward cache can keep the document alive after navigation.
  discardPhoto();
  controls();
});
