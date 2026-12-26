import { detectInWorker } from "../geometry/index.js";
import { withPhoto } from "../inference/image.js";
import { dispose } from "../inference/index.js";
import { t } from "./language.js";
const byId = (id) => document.getElementById(id);
const canvas = byId("preview");
const surface = byId("surface");
const outline = byId("outline");
const polygon = outline.querySelector("polygon");
const selector = byId("corner");
const precision = byId("precision");
const review = byId("review");
const moves = byId("moves");
const adjust = byId("adjust");
const panel = byId("corners");
const fullFrame = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
let rotation = 0;
// Only Apply / Done changes the crop passed to the recognizer.
let applied = null;
let corners = null;
let draft = "original";
// Dismissing a suggestion applies just to the current orientation.
const dismissed = new Set();
const proposals = new Map();
let detection;
const edgeStatus = byId("edge-status");
const edgePrompt = byId("edge-prompt");
const edgeMessageText = byId("edge-message");
const previewOutline = byId("preview-outline");
let documentMode = true;

// Read browser-oriented dimensions before requesting a downscaled bitmap.
// Only the compressed File and this small canvas survive photo review.
export function preview(photo, signal) {
  return withPhoto(photo, signal, async (image) => {
    const { naturalWidth: w, naturalHeight: h } = image;
    const scale = Math.min(1, 960 / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const thumbnail = await globalThis
      .createImageBitmap?.(photo, {
        imageOrientation: "from-image",
        resizeWidth: canvas.width,
        resizeHeight: canvas.height,
        resizeQuality: "medium",
      })
      .catch(() => null);
    try {
      signal.throwIfAborted();
      if (!thumbnail && w * h > 16000000)
        throw new Error("Try a smaller photo of up to 16 megapixels.");
      canvas.getContext("2d").drawImage(thumbnail || image, 0, 0, canvas.width, canvas.height);
      paint();
    } finally {
      thumbnail?.close();
    }
  });
}

// Only this small oriented sRGB buffer crosses the worker boundary. The canvas
// used for review and the original file remain available throughout.
function pixels() {
  const scale = Math.min(1, 640 / Math.max(canvas.width, canvas.height));
  const copy = document.createElement("canvas");
  copy.width = Math.round(canvas.width * scale);
  copy.height = Math.round(canvas.height * scale);
  try {
    // Use the same canvas resampling as the frozen comparison.
    const ctx = copy.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, copy.width, copy.height);
    ctx.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, copy.width, copy.height);
    return ctx.getImageData(0, 0, copy.width, copy.height);
  } finally {
    copy.width = copy.height = 1;
  }
}

export function stopEdges() {
  if (!detection) return;
  const current = detection;
  detection = null;
  current.abort();
  proposals.set(rotation, { status: "cancelled" });
  edgeMessage();
}

export async function findEdges() {
  if (
    !documentMode ||
    canvas.width === 1 ||
    document.hidden ||
    applied ||
    detection ||
    (proposals.has(rotation) && proposals.get(rotation).status !== "cancelled")
  )
    return;
  const current = new AbortController();
  detection = current;
  edgeMessage();
  let result;
  try {
    // A preceding multithreaded scan may have left an idle OCR worker.
    await dispose();
    if (current.signal.aborted) return;
    result = await detectInWorker(pixels(), { signal: current.signal, transfer: true });
  } catch {
    result = { status: "rejected", reason: "unavailable" };
  }
  if (detection !== current) return;
  detection = null;
  const { status, accepted, reason, uncertainCorner, corners: points } = result;
  // A rejected proposal may include diagnostic corners. Never display those.
  const valid = status === "review" || (status === "accepted" && accepted === true);
  proposals.set(
    rotation,
    valid && points?.length === 4
      ? { status, reason, uncertainCorner, points }
      : { status: "rejected", reason },
  );
  // A late completion must not move handles under a finger or keyboard focus.
  if (panel.hidden) paint();
  else edgeMessage();
}

function suggestion() {
  const proposal = proposals.get(rotation);
  return !applied && !dismissed.has(rotation) && proposal?.points ? proposal : null;
}

function edgeMessage() {
  const proposal = proposals.get(rotation);
  const editing = !panel.hidden;
  const enabled = documentMode && canvas.width > 1;
  let state = proposal?.status || "off";
  if (detection) state = "pending";
  if (!enabled) state = "off";
  edgeStatus.dataset.state = state;
  edgeStatus.hidden = !enabled;
  const view = byId("review");
  let kind = documentMode && applied ? "applied" : "original";
  if (editing) kind = draft;
  view.dataset.outline = kind;
  const proposed = kind === "suggested" || kind === "uncertain";
  const corner = selector.options[proposal?.uncertainCorner]?.text;
  const warn =
    state === "review" && (proposed || (kind === "original" && (editing || !!suggestion())));
  edgeStatus.classList.toggle("caution", warn);
  let message = "Full photo selected.";
  if (kind === "applied") message = "Selected area will be read.";
  else if (kind === "manual") message = "Adjusting corners manually.";
  else if (kind === "suggested") message = "Suggested outline. Check all four corners.";
  else if (warn) {
    message = "Uncertain outline. Check every edge.";
    if (proposed && proposal.reason === "competing-pages")
      message = "Multiple outlines found. Check which page is marked.";
    if (proposed && proposal.reason === "inferred-corner")
      message = "One corner is estimated. Check it carefully.";
    if (proposed && proposal.reason === "fitted-edge")
      message = "A corner is outside the photo. Check the fitted outline.";
    if (corner && proposed) message = "{corner} is estimated. Check this corner.";
    if (corner && proposed && proposal.reason === "fitted-edge")
      message = "{corner} is out of frame. Check the edge or retake.";
    if (!editing) message = "Full photo selected.";
  } else if (state === "accepted" && suggestion()) message = "Outline found. Full photo selected.";
  else if (state === "pending") message = "Looking for page edges…";
  else if (state === "rejected" || state === "cancelled") {
    // Report a failed check separately from a successful check that found no page.
    if (
      state === "cancelled" ||
      ["timeout", "worker-error", "unavailable", "invalid-preview"].includes(proposal.reason)
    )
      message = "Couldn’t check edges. Set corners manually.";
    else if (!editing) message = "No clear outline. Use the full photo or adjust corners.";
    else if (proposal.reason === "no-closed-page" || proposal.reason === "clipped")
      message = "Set corners here or retake with all four in view.";
    else message = "No clear outline. Set the corners manually.";
  }
  let prompt = "";
  if (warn && !editing) {
    prompt = t("Check the outline.");
    if (corner)
      prompt = t(
        proposal.reason === "fitted-edge" ? "{corner} is out of frame." : "{corner} is estimated.",
        { corner },
      );
  }
  if (edgePrompt.textContent !== prompt) {
    edgePrompt.textContent = prompt;
    edgePrompt.parentElement.hidden = !prompt;
  }
  const text = t(message, { corner });
  if (edgeMessageText.textContent !== text) edgeMessageText.textContent = text;
  previewOutline.hidden = !editing || !!corners || !proposal?.points;
  const done = byId("done");
  const cancel = byId("undo-crop");
  const label = t(proposed ? "Apply" : "Done");
  if (done.textContent !== label) done.textContent = label;
  const discard = t(proposed && !applied ? "Keep original" : "Cancel");
  if (cancel.textContent !== discard) cancel.textContent = discard;
}

function proposalKind(proposal) {
  return proposal.status === "accepted" ? "suggested" : "uncertain";
}

function propose() {
  const proposal = proposals.get(rotation);
  if (!proposal?.points || corners || panel.hidden) return;
  corners = proposal.points;
  draft = proposalKind(proposal);
}

export function resetPreview() {
  generation++;
  stopEdges();
  proposals.clear();
  applied = null;
  dismissed.clear();
  canvas.width = canvas.height = 1;
  rotation = 0;
  corners = null;
  selector.selectedIndex = 0;
  edit(false);
}

export function photoOptions() {
  return { rotation, corners: documentMode ? applied : null };
}

export function selectMode(mode) {
  if (mode !== "document") {
    if (!panel.hidden) undo();
    generation++;
    stopEdges();
  }
  documentMode = mode === "document";
  adjust.hidden = !documentMode;
  edit(false);
  findEdges();
}

function edit(open) {
  hideLoupe();
  adjust.setAttribute("aria-expanded", String(open));
  panel.hidden = !open;
  byId("toolbar").hidden = open;
  corners = applied;
  draft = applied ? "manual" : "original";
  if (open && suggestion()) propose();
  if (!open) precision.open = false;
  paint();
}

function paint() {
  edgeMessage();
  surface.style.setProperty("--ratio", canvas.width / canvas.height);
  canvas.setAttribute(
    "aria-label",
    t("Photo preview, rotated {angle}° clockwise", { angle: rotation }),
  );
  // Only the editor owns a draft. The small markers are a visual overlay
  // on the oriented canvas and never change the recognition options.
  const hint = panel.hidden && documentMode ? suggestion() : null;
  const frame = corners || hint?.points || fullFrame;
  outline.hidden = !documentMode || (panel.hidden && !applied && !hint);
  if (panel.hidden && !outline.hidden) {
    outline.dataset.preview = applied ? "applied" : proposalKind(hint);
  } else delete outline.dataset.preview;
  const points = frame.map(({ x, y }) => [100 * x, 100 * y].join(",")).join(" ");
  polygon.setAttribute("points", points);
  // In review the same path adds a contrasting rim. Only editing masks the exterior.
  const mask = panel.hidden ? "" : "M0 0H100V100H0Z";
  outline.querySelector("path").setAttribute("d", mask + "M" + points + "Z");
  const selected = selector.selectedIndex;
  const proposal = panel.hidden ? hint : proposals.get(rotation);
  const uncertain = panel.hidden || draft === "uncertain" ? proposal?.uncertainCorner : null;
  handles.forEach((handle, i) => {
    handle.hidden = panel.hidden;
    handle.setAttribute(
      "aria-label",
      t(["Top left corner", "Top right corner", "Bottom right corner", "Bottom left corner"][i]),
    );
    const marker = panel.hidden ? marks[i] : handle;
    marker.classList.toggle("uncertain", i === uncertain);
    marker.style.left = frame[i].x * 100 + "%";
    marker.style.top = frame[i].y * 100 + "%";
    handle.setAttribute("aria-pressed", String(selected === i));
  });
  const point = frame[selected];
  byId("position").textContent = t("{corner} at {x}% across, {y}% down", {
    corner: selector.selectedOptions[0].text,
    x: Math.round(100 * point.x),
    y: Math.round(100 * point.y),
  });
}

function move(i, x, y) {
  const next = [...(corners || fullFrame)];
  const clamp = (n) => Math.min(1, Math.max(0, n));
  next[i] = { x: clamp(x), y: clamp(y) };
  // Only accept a clockwise, convex frame with room to rectify the sheet.
  for (let k = 0; k < 4; k++) {
    const a = next[k],
      b = next[(k + 1) % 4],
      c = next[(k + 2) % 4];
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) < 0.01) {
      byId("position").textContent = t("Keep the corners apart and in order.");
      return;
    }
  }
  corners = next;
  if (draft === "original") draft = "manual";
  paint();
}

const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

// The preview already has EXIF and user rotation applied. Sample a small
// square around the accepted point (not the finger) in that same coordinate
// system. A drag can send several updates between paints.
const loupe = byId("loupe");
let loupeFrame;
let loupeTimer;
function hideLoupe() {
  clearTimeout(loupeTimer);
  if (loupeFrame != null) cancelAnimationFrame(loupeFrame);
  loupeFrame = null;
  if (!loupe.hidden) {
    loupe.hidden = true;
    loupe.width = loupe.height = 1;
  }
}

function showLoupe() {
  if (loupeFrame != null) return;
  loupeFrame = requestAnimationFrame(() => {
    loupeFrame = null;
    if (panel.hidden || document.hidden) return;
    const rect = canvas.getBoundingClientRect();
    const point = (corners || fullFrame)[selector.selectedIndex];
    const x = rect.left + point.x * rect.width;
    const y = rect.top + point.y * rect.height;
    // During pinch zoom only part of the layout viewport may be visible.
    const viewport = window.visualViewport;
    const left = (viewport?.offsetLeft || 0) + 6;
    const top = (viewport?.offsetTop || 0) + 6;
    const right = left + (viewport?.width || innerWidth) - 12;
    const bottom = top + (viewport?.height || innerHeight) - 12;
    if (
      !rect.width ||
      !rect.height ||
      rect.bottom < top ||
      rect.top > bottom ||
      rect.left > right ||
      rect.right < left
    )
      return hideLoupe();
    const size = Math.min(90, (right - left) * 0.42, (bottom - top) * 0.42);
    // Prefer the opposite top corner, as on iOS. Use the other end of the
    // sheet if the finger approaches, even on a very narrow portrait photo.
    const clamp = (n, low, high) => Math.max(low, Math.min(n, high));
    const atLeft = x > (Math.max(rect.left, left) + Math.min(rect.right, right)) / 2;
    const nearX = atLeft ? rect.left + 6 : rect.right - size - 6;
    let dx = clamp(nearX, left, right - size);
    let dy = clamp(rect.top + 6, top, bottom - size);
    const near = () => Math.hypot(x - dx - size / 2, y - dy - size / 2) < size / 2 + 48;
    if (near()) dy = clamp(rect.bottom - size - 6, top, bottom - size);
    if (near()) dx = clamp(atLeft ? x - size - 48 : x + 48, left, right - size);
    loupe.style.left = ((dx - rect.left) / rect.width) * 100 + "%";
    loupe.style.top = ((dy - rect.top) / rect.height) * 100 + "%";
    loupe.style.width = (size / rect.width) * 100 + "%";

    if (loupe.width === 1) loupe.width = loupe.height = 180;
    const ctx = loupe.getContext("2d");
    if (!ctx) return;
    const scale = loupe.width / size;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const w = (size * canvas.width) / (rect.width * 2.5);
    const h = (size * canvas.height) / (rect.height * 2.5);
    // Safari can stretch a partially out-of-bounds source over the entire
    // lens. Leave the clipped portion blank so the reticle stays on the corner.
    const sx = point.x * canvas.width - w / 2;
    const sy = point.y * canvas.height - h / 2;
    const x0 = Math.max(0, sx);
    const y0 = Math.max(0, sy);
    const sw = Math.min(canvas.width, sx + w) - x0;
    const sh = Math.min(canvas.height, sy + h) - y0;
    ctx.drawImage(
      canvas,
      x0,
      y0,
      sw,
      sh,
      ((x0 - sx) * size) / w,
      ((y0 - sy) * size) / h,
      (sw * size) / w,
      (sh * size) / h,
    );
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 3, 0, Math.PI * 2);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = "#096569";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    loupe.hidden = false;
  });
}

function repositionLoupe() {
  if (!loupe.hidden) showLoupe();
}
window.addEventListener("scroll", repositionLoupe);
window.addEventListener("resize", repositionLoupe);
window.visualViewport?.addEventListener("resize", repositionLoupe);
window.visualViewport?.addEventListener("scroll", repositionLoupe);
document.addEventListener("visibilitychange", hideLoupe);

function nudge(key, step = 0.01) {
  const [dx, dy] = direction[key];
  const index = selector.selectedIndex;
  const { x, y } = (corners || fullFrame)[index];
  move(index, x + dx * step, y + dy * step);
  if (precision.open) revealCorner();
  clearTimeout(loupeTimer);
  showLoupe();
  loupeTimer = setTimeout(hideLoupe, 1000);
}

const marks = fullFrame.map(() => {
  const mark = document.createElement("span");
  mark.setAttribute("aria-hidden", "true");
  outline.append(mark);
  return mark;
});

const handles = Array.from(selector.options, (option, i) => {
  const handle = document.createElement("button");
  handle.type = "button";
  let offset;
  handle.setAttribute("aria-describedby", "edge-status corner-help keys position");
  handle.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    if (event.pointerType === "touch") event.preventDefault();
    clearTimeout(loupeTimer);
    selector.selectedIndex = i;
    const rect = handle.getBoundingClientRect();
    offset = {
      id: event.pointerId,
      x: event.clientX - rect.x - rect.width / 2,
      y: event.clientY - rect.y - rect.height / 2,
    };
    handle.setPointerCapture(event.pointerId);
    paint();
    showLoupe();
  });
  handle.addEventListener("pointermove", (event) => {
    if (
      offset?.id !== event.pointerId ||
      panel.hidden ||
      !handle.hasPointerCapture(event.pointerId)
    )
      return;
    const rect = canvas.getBoundingClientRect();
    move(
      i,
      (event.clientX - rect.x - offset.x) / rect.width,
      (event.clientY - rect.y - offset.y) / rect.height,
    );
    showLoupe();
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    handle.addEventListener(type, (event) => {
      if (event.pointerId !== offset?.id) return;
      offset = null;
      hideLoupe();
    });
  }
  handle.addEventListener("focus", () => {
    if (selector.selectedIndex !== i) hideLoupe();
    selector.selectedIndex = i;
    paint();
  });
  handle.addEventListener("click", () => {
    selector.selectedIndex = i;
    paint();
  });
  handle.addEventListener("keydown", (event) => {
    if (!Object.hasOwn(direction, event.key)) return;
    event.preventDefault();
    selector.selectedIndex = i;
    nudge(event.key, event.shiftKey ? 0.05 : 0.01);
  });
  outline.append(handle);
  return handle;
});

document.addEventListener("languagechange-ui", paint);
function controlsBottom() {
  return Math.max(moves.getBoundingClientRect().bottom, selector.getBoundingClientRect().bottom);
}

function revealCorner() {
  const box = handles[selector.selectedIndex].getBoundingClientRect();
  const bottom = controlsBottom();
  if (box.top < 4 || bottom > innerHeight - 4)
    window.scrollBy({ top: Math.min(box.top - 4, bottom - innerHeight + 4), behavior: "instant" });
}

// A translated picker and wrapped summary can use more space than the
// photo. Reserve the measured controls, a half-handle and both focus rings.
function fitControls() {
  review.classList.remove("compact");
  surface.style.maxWidth = "";
  if (!precision.open) return;
  const room = innerHeight - 32;
  if (controlsBottom() - surface.getBoundingClientRect().top > room) {
    review.classList.add("compact");
    const controls = controlsBottom() - surface.getBoundingClientRect().bottom;
    surface.style.maxWidth = `calc(${Math.max(64, room - controls)}px * var(--ratio))`;
  }
  revealCorner();
}
precision.addEventListener("toggle", fitControls);
window.addEventListener("resize", fitControls);
new ResizeObserver(fitControls).observe(precision);
selector.addEventListener("change", () => {
  hideLoupe();
  paint();
  revealCorner();
});
moves.addEventListener("click", (event) => {
  const key = event.target.closest("button")?.dataset.key;
  if (key) nudge(key);
});
previewOutline.addEventListener("click", () => {
  propose();
  paint();
  handles[selector.selectedIndex].focus();
});
byId("reset-corners").addEventListener("click", () => {
  hideLoupe();
  draft = "original";
  corners = null;
  paint();
});
// Only a generation number goes in history. An old Forward entry must
// never restore a photo or open an editor on a replacement capture.
let generation = 0;
function undo() {
  edit(false);
  if (history.state?.crop === generation) history.back();
  adjust.focus();
}
byId("undo-crop").addEventListener("click", () => {
  // Keep original dismisses the suggestion. Escape simply cancels the edit.
  if (!applied && (draft === "suggested" || draft === "uncertain")) dismissed.add(rotation);
  undo();
});
byId("review").addEventListener("keydown", (event) => {
  if (!panel.hidden && event.key === "Escape") undo();
});
byId("done").addEventListener("click", () => {
  const changed = JSON.stringify(corners) !== JSON.stringify(applied);
  applied = corners;
  dismissed.add(rotation);
  undo();
  if (changed) document.dispatchEvent(new Event("photochange"));
});
adjust.addEventListener("click", () => {
  history.pushState({ crop: generation }, "");
  edit(true);
  handles[selector.selectedIndex].focus();
});
window.addEventListener("popstate", () => {
  if (history.state?.readerPanel) return;
  if (history.state?.crop === generation && !byId("review").hidden && documentMode) {
    if (panel.hidden) {
      edit(true);
      handles[selector.selectedIndex].focus();
    }
  } else if (!panel.hidden) {
    edit(false);
    adjust.focus();
  }
});
byId("rotate").addEventListener("click", () => {
  stopEdges();
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.getContext("2d").drawImage(canvas, 0, 0);
  canvas.width = copy.height;
  canvas.height = copy.width;
  const ctx = canvas.getContext("2d");
  ctx.translate(canvas.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(copy, 0, 0);
  copy.width = copy.height = 1;
  rotation = (rotation + 90) % 360;
  document.dispatchEvent(new Event("photochange"));
  if (applied) {
    corners = applied.map(({ x, y }) => ({ x: 1 - y, y: x }));
    corners.unshift(corners.pop());
    applied = corners;
  }
  paint();
  byId("status").textContent = canvas.getAttribute("aria-label");
  findEdges();
});
