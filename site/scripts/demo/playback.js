// Leave the clean surface visible briefly before overlaying the measurements.
const HOLD_AFTER_REVEAL_MS = 470;

export function getPlaybackLabel({ reduced, atEnd, playing, paused }) {
  if (reduced) return atEnd ? "First step" : "Next step";
  if (playing) return "Pause";
  if (atEnd) return "Replay demo";
  if (paused) return "Continue";
  return "Play demo";
}

/**
 * Own the step timer. Visibility suspends automatic playback, while a manual
 * pause or step selection stays in effect until the user presses Continue.
 */
export function createPlayback(surface, prefersReducedMotion, onChange) {
  let steps = [];
  let index = 0;
  let visible = false;
  let paused = false;
  let timer;
  let requested = false;

  function atEnd() {
    return index === steps.length - 1;
  }

  function refresh({ announce = false, resumed = false } = {}) {
    clearTimeout(timer);
    const reduced = prefersReducedMotion();
    const step = steps[index];
    const playing = Boolean(step && visible && !paused && !reduced && !atEnd());
    onChange({ step, index, atEnd: atEnd(), playing, paused, reduced, announce });
    // Apply the target step's CSS pose before releasing the opening camera.
    if (index !== 0) surface.finish();
    if (!playing) return;

    let delay = step.durationMs;
    const remaining = surface.remainingMs();
    if (index === 0 && remaining > 0) {
      delay = Math.max(resumed ? 0 : delay, remaining + HOLD_AFTER_REVEAL_MS);
    }
    timer = setTimeout(() => {
      index++;
      // Keep autoplay quiet. A requested replay announces its result once,
      // without queuing speech faster than a screen reader can finish it.
      refresh({ announce: requested && atEnd() });
    }, delay);
  }

  function reset(nextSteps) {
    steps = nextSteps;
    requested = false;
    paused = false;
    index = prefersReducedMotion() && steps.length ? steps.length - 1 : 0;
    refresh();
  }

  function select(nextIndex) {
    if (!steps[nextIndex]) return;
    index = nextIndex;
    paused = true;
    if (index === 0 && !prefersReducedMotion()) surface.replay();
    refresh({ announce: true });
  }

  function toggle() {
    if (!steps.length) return;
    if (prefersReducedMotion()) return select((index + 1) % steps.length);
    requested = true;
    if (atEnd() || (!visible && !paused)) {
      index = 0;
      paused = false;
      surface.replay();
      refresh({ announce: true });
    } else if (paused) {
      paused = false;
      const resumed = surface.resume();
      refresh({ resumed });
    } else {
      paused = true;
      surface.pause();
      refresh({ announce: true });
    }
  }

  function setVisible(value) {
    if (visible === value) return;
    visible = value;
    refresh();
  }

  function showOutput() {
    select(steps.length - 1);
  }

  return { reset, refresh, setVisible, toggle, select, atEnd, showOutput };
}
