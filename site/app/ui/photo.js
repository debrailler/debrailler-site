import { t } from "./language.js";
const byId = (id) => document.getElementById(id);
const canvas = byId("preview");
const surface = byId("surface");
const outline = byId("outline");
const polygon = outline.querySelector("polygon");
const selector = byId("corner");
const adjust = byId("adjust");
const panel = byId("corners");
const fullFrame = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
let rotation = 0;
let corners = null;
let previous = null;
let documentMode = true;

// Read browser-oriented dimensions before requesting a downscaled bitmap.
// Only the compressed File and this small canvas survive photo review.
export async function preview(photo, signal) {
  if (
    !photo.size ||
    photo.size > 32 * 1024 * 1024 ||
    (photo.type && !/^image\/(jpeg|png|webp|heic|heif|avif|bmp|gif|tiff)$/i.test(photo.type))
  ) {
    throw new Error("Choose a photo under 32 MB, such as a JPEG or PNG.");
  }
  const image = new Image();
  image.decoding = "async";
  const url = URL.createObjectURL(photo);
  let thumbnail, cancel;
  try {
    await new Promise((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      image.onload = resolve;
      image.onerror = reject;
      image.src = url;
    });
    const { naturalWidth: w, naturalHeight: h } = image;
    if (!w || !h || w * h > 50000000 || Math.max(w, h) > 16000) {
      throw new Error("This photo is too large. Try a smaller copy.");
    }
    const scale = Math.min(1, 960 / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    if (globalThis.createImageBitmap) {
      thumbnail = await createImageBitmap(photo, {
        imageOrientation: "from-image",
        resizeWidth: canvas.width,
        resizeHeight: canvas.height,
        resizeQuality: "medium",
      }).catch(() => null);
    }
    if (!thumbnail && w * h > 16000000)
      throw new Error("Try a smaller photo of up to 16 megapixels.");
    signal.throwIfAborted();
    canvas.getContext("2d").drawImage(thumbnail || image, 0, 0, canvas.width, canvas.height);
    paint();
  } finally {
    signal.removeEventListener("abort", cancel);
    thumbnail?.close();
    image.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

export function resetPreview() {
  canvas.width = canvas.height = 1;
  rotation = 0;
  corners = null;
  selector.selectedIndex = 0;
  edit(false);
}

export function photoOptions() {
  return { rotation, corners: documentMode ? corners : null };
}

export function selectMode(mode) {
  documentMode = mode === "document";
  adjust.hidden = !documentMode;
  edit(false);
}

function edit(open) {
  adjust.setAttribute("aria-expanded", String(open));
  panel.hidden = !open;
  byId("toolbar").hidden = open;
  if (open) previous = corners;
  else byId("precision").open = false;
  paint();
}

function paint() {
  surface.style.setProperty("--ratio", canvas.width / canvas.height);
  canvas.setAttribute(
    "aria-label",
    t("Photo preview, rotated {angle}° clockwise", { angle: rotation }),
  );
  const frame = corners || fullFrame;
  outline.hidden = !documentMode || (!corners && panel.hidden);
  const points = frame.map(({ x, y }) => [100 * x, 100 * y].join(",")).join(" ");
  polygon.setAttribute("points", points);
  outline.querySelector("path").setAttribute("d", "M0 0H100V100H0ZM" + points + "Z");
  const selected = selector.selectedIndex;
  handles.forEach((handle, i) => {
    handle.hidden = panel.hidden;
    handle.setAttribute(
      "aria-label",
      t(["Top left corner", "Top right corner", "Bottom right corner", "Bottom left corner"][i]),
    );
    handle.style.left = frame[i].x * 100 + "%";
    handle.style.top = frame[i].y * 100 + "%";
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
  paint();
}

const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function nudge(key, step = 0.01) {
  const [dx, dy] = direction[key];
  const index = selector.selectedIndex;
  const { x, y } = (corners || fullFrame)[index];
  move(index, x + dx * step, y + dy * step);
}

const handles = Array.from(selector.options, (option, i) => {
  const handle = document.createElement("button");
  handle.type = "button";
  let offset;
  handle.setAttribute("aria-describedby", "corner-help keys position");
  handle.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary) return;
    selector.selectedIndex = i;
    const rect = handle.getBoundingClientRect();
    offset = {
      x: event.clientX - rect.x - rect.width / 2,
      y: event.clientY - rect.y - rect.height / 2,
    };
    handle.setPointerCapture(event.pointerId);
    paint();
  });
  handle.addEventListener("pointermove", (event) => {
    if (!handle.hasPointerCapture(event.pointerId)) return;
    const rect = canvas.getBoundingClientRect();
    move(
      i,
      (event.clientX - rect.x - offset.x) / rect.width,
      (event.clientY - rect.y - offset.y) / rect.height,
    );
  });
  handle.addEventListener("focus", () => {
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
selector.addEventListener("change", paint);
byId("moves").addEventListener("click", (event) => {
  const key = event.target.closest("button")?.dataset.key;
  if (key) nudge(key);
});
byId("reset-corners").addEventListener("click", () => {
  corners = null;
  paint();
});
function undo() {
  corners = previous;
  edit(false);
  adjust.focus();
}
byId("undo-crop").addEventListener("click", undo);
byId("review").addEventListener("keydown", (event) => {
  if (!panel.hidden && event.key === "Escape") undo();
});
byId("done").addEventListener("click", () => {
  edit(false);
  adjust.focus();
});
adjust.addEventListener("click", () => {
  edit(panel.hidden);
  if (!panel.hidden) handles[selector.selectedIndex].focus();
});
byId("rotate").addEventListener("click", () => {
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
  if (corners) {
    corners = corners.map(({ x, y }) => ({ x: 1 - y, y: x }));
    corners.unshift(corners.pop());
  }
  paint();
  byId("status").textContent = canvas.getAttribute("aria-label");
});
