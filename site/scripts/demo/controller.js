import { MAX_CHARACTERS, validate } from "../braille/codec.js";
import { emboss } from "../braille/layout.js";
import { recognize } from "../braille/recognition.js";
import { createSurface } from "../rendering/surface.js";
import { drawDiagram } from "./diagram.js";
import { createPlayback, getPlaybackLabel } from "./playback.js";
import { describeStep, readers } from "./steps.js";

const icons = {
  play: "M7 4l12 8-12 8Z",
  pause: "M7 5h3v14H7zM14 5h3v14h-3z",
  replay: "M3 5v6h6M3.3 11a9 9 0 1 1 2.2 7",
};

function showValidation(input, error) {
  const count = Array.from(input.value).length;
  document.getElementById("counter").textContent =
    count > MAX_CHARACTERS ? "Over limit" : `${count} / ${MAX_CHARACTERS}`;
  const message = document.getElementById("message");
  if (message.textContent !== error) message.textContent = error;
  message.classList.toggle("invalid", Boolean(error && input.value));
  input.setAttribute("aria-invalid", String(Boolean(error)));
}

function showDots(rows) {
  const list = document.getElementById("dot-list");
  list.replaceChildren();
  for (const row of rows) {
    const item = document.createElement("li");
    const cells = row.map((mask, index) => {
      const dots = [1, 2, 3, 4, 5, 6].filter((dot) => mask & (1 << (dot - 1)));
      if (!dots.length) return `Cell ${index + 1} is blank.`;
      const label = dots.length === 1 ? "Dot" : "Dots";
      return `Cell ${index + 1}. ${label} ${dots.join(", ")}.`;
    });
    item.textContent = cells.join(" ") || "Blank row.";
    list.append(item);
  }
}

function showTranscript(result) {
  const text = result?.text ?? "";
  document.getElementById("printed").textContent = text;
  document.getElementById("decoded").textContent = text;
  document.getElementById("raw").textContent = result?.raw ?? "";
  document
    .getElementById("result")
    .classList.toggle("long", text.length > 17 || text.includes("\n"));
}

export function setupDemo(prefersReducedMotion) {
  const input = document.getElementById("sample");
  const visual = document.getElementById("visual");
  const scene = document.getElementById("scene");
  const caption = document.getElementById("caption");
  const announcement = document.getElementById("announce");
  const stepButtons = [...visual.querySelectorAll(".stages button")];
  const play = document.getElementById("play");
  const skip = document.getElementById("skip");
  const surface = createSurface(
    document.getElementById("paper"),
    document.getElementById("render-note"),
    prefersReducedMotion,
  );
  const playback = createPlayback(surface, prefersReducedMotion, showStep);
  let mode;
  let result;

  function showStep(state) {
    const { step, index, atEnd, playing, announce } = state;
    visual.dataset.stage = step?.id ?? "empty";
    surface.setCurved(mode === "document" && (step?.id === "orient" || atEnd));
    caption.textContent = step?.caption ?? "Waiting for a sample.";
    stepButtons.forEach((button, position) => {
      button.setAttribute("aria-pressed", String(Boolean(step && position === index)));
      button.classList.toggle("past", position < index);
    });
    if (step) {
      const reader = readers[mode];
      const position = `Step ${index + 1} of ${reader.steps.length}`;
      const summary = `${reader.name}. ${position}. ${step.label}. ${describeStep(step, result)}`;
      scene.setAttribute("aria-label", summary);
      if (announce) announcement.textContent = summary;
    } else {
      scene.setAttribute("aria-label", caption.textContent);
    }

    play.querySelector("span").textContent = getPlaybackLabel(state);
    const icon = document.getElementById("play-icon");
    const action = playing ? icons.pause : icons.play;
    icon.setAttribute("d", atEnd ? icons.replay : action);
    icon.setAttribute("fill", atEnd ? "none" : "currentColor");
    const inspect = atEnd || state.paused;
    skip.textContent = inspect ? "View Braille" : "Skip to output";
    skip.setAttribute("aria-controls", inspect ? "transcript" : "scene");
    skip.onclick = inspect ? openTranscript : playback.showOutput;
    if (inspect) skip.setAttribute("aria-haspopup", "dialog");
    else skip.removeAttribute("aria-haspopup");
  }

  function updateSample({ opening = false } = {}) {
    const error = validate(input.value);
    showValidation(input, error);
    for (const control of [...stepButtons, play, skip]) control.disabled = Boolean(error);
    announcement.textContent = "";

    // An empty page clears both renderers, including a previous valid transcript.
    const page = error
      ? { dots: [], layout: { x: 0, y: 0, step: 1, rows: [] }, mode }
      : emboss(input.value, mode);
    result = error ? null : recognize(page);
    showTranscript(result);
    drawDiagram(page, result);
    surface.show(page, { opening });
    playback.reset(error ? [] : readers[mode].steps);
  }

  function selectReader(nextMode) {
    if (mode === nextMode || !Object.hasOwn(readers, nextMode)) return;
    const initial = !mode;
    mode = nextMode;
    visual.dataset.mode = mode;
    const reader = readers[mode];
    reader.steps.forEach((step, index) => {
      const button = stepButtons[index];
      button.dataset.step = step.id;
      button.querySelector(".step-label").textContent = step.label;
    });
    updateSample({ opening: true });
    if (!initial && result) announcement.textContent = scene.getAttribute("aria-label");
  }

  input.addEventListener("input", (event) => {
    if (!event.isComposing) updateSample();
  });
  input.addEventListener("compositionend", () => updateSample());
  document.getElementById("reset").addEventListener("click", () => {
    input.value = input.defaultValue;
    updateSample({ opening: true });
    input.focus();
  });
  stepButtons.forEach((button, index) =>
    button.addEventListener("click", () => playback.select(index)),
  );
  play.addEventListener("click", playback.toggle);
  function openTranscript() {
    showDots(result.cells);
    skip.focus({ preventScroll: true });
    document.getElementById("transcript").showModal();
  }
  for (const radio of document.querySelectorAll("input[name=reader]")) {
    radio.addEventListener("change", () => {
      if (radio.checked) selectReader(radio.value);
    });
  }

  selectReader(document.querySelector("input[name=reader]:checked").value);
  surface.observe(scene, playback.setVisible);

  return function motionChanged() {
    surface.motionChanged();
    if (result && prefersReducedMotion()) playback.showOutput();
    else playback.refresh();
  };
}
