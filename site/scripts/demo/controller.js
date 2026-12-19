import { MAX_CHARACTERS, validate } from "../braille/codec.js";
import { emboss } from "../braille/layout.js";
import { recognize } from "../braille/recognition.js";
import { createSurface } from "../rendering/surface.js";
import { drawDiagram } from "./diagram.js";
import { createPlayback, getPlaybackLabel } from "./playback.js";
import { readers } from "./steps.js";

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
  message.textContent = error;
  message.classList.toggle("invalid", Boolean(error && input.value));
  input.setAttribute("aria-invalid", String(Boolean(error && input.value.trim())));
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
    caption.textContent = step?.caption ?? "Waiting for a sample.";
    stepButtons.forEach((button, position) => {
      button.setAttribute("aria-pressed", String(Boolean(step && position === index)));
      button.classList.toggle("past", position < index);
    });
    if (announce && step) {
      announcement.textContent = atEnd
        ? `Decoded text. ${result.text}`
        : `${step.label}. ${step.caption}`;
    }

    play.querySelector("span").textContent = getPlaybackLabel(state);
    const icon = document.getElementById("play-icon");
    const action = playing ? icons.pause : icons.play;
    icon.setAttribute("d", atEnd ? icons.replay : action);
    icon.setAttribute("fill", atEnd ? "none" : "currentColor");
    skip.textContent = atEnd ? "View Braille" : "Skip to output";
    if (atEnd) skip.setAttribute("aria-haspopup", "dialog");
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
    mode = nextMode;
    visual.dataset.mode = mode;
    const reader = readers[mode];
    reader.steps.forEach((step, index) => {
      const button = stepButtons[index];
      button.dataset.step = step.id;
      button.querySelector(".step-label").textContent = step.label;
    });
    updateSample({ opening: true });
    if (result) {
      const summary = prefersReducedMotion() ? `Decoded text. ${result.text}` : caption.textContent;
      announcement.textContent = `${reader.name} reader. ${summary}`;
    }
  }

  input.addEventListener("input", (event) => {
    if (!event.isComposing) updateSample();
  });
  input.addEventListener("compositionend", () => updateSample());
  document.getElementById("reset").addEventListener("click", () => {
    input.value = input.defaultValue;
    updateSample({ opening: true });
    input.focus({ preventScroll: true });
  });
  stepButtons.forEach((button, index) =>
    button.addEventListener("click", () => playback.select(index)),
  );
  play.addEventListener("click", playback.toggle);
  skip.addEventListener("click", () => {
    if (playback.atEnd()) document.getElementById("transcript").showModal();
    else playback.showOutput();
  });
  for (const radio of document.querySelectorAll("input[name=reader]")) {
    radio.addEventListener("change", () => {
      if (radio.checked) selectReader(radio.value);
    });
  }

  selectReader(document.querySelector("input[name=reader]:checked").value);
  surface.observe(document.getElementById("scene"), playback.setVisible);

  return function motionChanged() {
    surface.motionChanged();
    if (result && prefersReducedMotion()) playback.showOutput();
    else playback.refresh();
  };
}
