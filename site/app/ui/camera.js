import { t } from "./language.js";
// The native camera picker stays available even if a browser advertises
// ImageCapture but the device cannot take a still photo through it.
export function setupCamera(onPhoto, onFailure) {
  const button = document.querySelector("#live");
  const dialog = document.querySelector("#viewfinder");
  const video = dialog.querySelector("video");
  const shutter = document.querySelector("#shutter");
  const guidance = document.querySelector("#guidance");
  if (!navigator.mediaDevices?.getUserMedia || !globalThis.ImageCapture?.prototype?.takePhoto)
    return;

  let stream;
  let attempt = 0;
  let timer;
  let lighting;

  // Sample only a tiny frame once per second while the viewfinder is open.
  // Never run the reader or keep the camera alive during a scan.
  function checkLight() {
    const sample = document.createElement("canvas");
    sample.width = 24;
    sample.height = 18;
    const context = sample.getContext("2d", { willReadFrequently: true });
    const tip = t(
      document.querySelector("#reader").dataset.mode === "signs"
        ? "Move closer. Keep the whole line of dots in focus."
        : "Hold the camera parallel. Frame all four corners.",
    );
    guidance.textContent = tip;
    if (!context) return;
    lighting = setInterval(() => {
      if (!video.videoWidth || video.readyState < 2) return;
      context.drawImage(video, 0, 0, sample.width, sample.height);
      const pixels = context.getImageData(0, 0, sample.width, sample.height).data;
      let total = 0;
      for (let i = 0; i < pixels.length; i += 4) total += pixels[i] + pixels[i + 1] + pixels[i + 2];
      const level = total / (3 * sample.width * sample.height);
      let message = tip;
      if (level < 36) message = t("It’s dark. Aim a lamp from the top edge.");
      if (level > 247) message = t("Try moving the light to reduce glare.");
      if (guidance.textContent !== message) guidance.textContent = message;
    }, 1200);
  }

  // Pinch zoom and panning change the visible area without resizing the
  // layout viewport. Keep both controls reachable at the user's zoom level.
  const viewport = window.visualViewport;
  function fit() {
    const zoomed = viewport?.scale > 1;
    dialog.style.left = zoomed ? viewport.offsetLeft + "px" : "";
    dialog.style.top = zoomed ? viewport.offsetTop + "px" : "";
    dialog.style.width = zoomed ? viewport.width + "px" : "";
    dialog.style.height = zoomed ? viewport.height + "px" : "";
  }

  function stop() {
    ++attempt;
    clearTimeout(timer);
    clearInterval(lighting);
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    viewport?.removeEventListener("resize", fit);
    viewport?.removeEventListener("scroll", fit);
    video.srcObject = null;
    dialog.close();
  }

  function fail() {
    stop();
    onFailure(t("Live camera unavailable. Check camera access or import a photo."));
  }

  button.hidden = false;
  button.addEventListener("click", async () => {
    const id = ++attempt;
    document.querySelector("#error").textContent = "";
    guidance.textContent = t("Waiting for camera access…");
    shutter.disabled = true;
    // Safari doesn't always focus a tapped button. Give the native dialog
    // a reliable return target, including when a permission prompt is cancelled.
    button.focus({ preventScroll: true });
    fit();
    viewport?.addEventListener("resize", fit);
    viewport?.addEventListener("scroll", fit);
    dialog.showModal();
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } },
        audio: false,
      });
      if (id !== attempt) {
        next.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = next;
      // The permission prompt can stay open indefinitely. Once granted,
      // release a stream that never starts producing a preview.
      timer = setTimeout(fail, 15000);
      const [track] = stream.getVideoTracks();
      if (!track || track.readyState === "ended") return fail();
      track.addEventListener("ended", () => {
        if (id === attempt) fail();
      });
      const capabilities = track.getCapabilities?.();
      if (capabilities?.focusMode?.includes("continuous")) {
        await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
        if (id !== attempt) return;
      }
      video.srcObject = stream;
      await video.play();
      if (id !== attempt) return;
      clearTimeout(timer);
      checkLight();
      shutter.disabled = false;
    } catch {
      if (id === attempt) fail();
    }
  });

  shutter.addEventListener("click", async () => {
    const id = attempt;
    shutter.disabled = true;
    clearInterval(lighting);
    guidance.textContent = t("Taking photo…");
    timer = setTimeout(fail, 15000);
    try {
      const capture = new ImageCapture(stream.getVideoTracks()[0]);
      const capabilities = await capture.getPhotoCapabilities?.().catch(() => null);
      if (id !== attempt) return;
      const width = capabilities?.imageWidth;
      const options = width ? { imageWidth: Math.max(width.min, Math.min(3264, width.max)) } : {};
      const photo = await capture.takePhoto(options);
      if (id !== attempt) return;
      stop();
      onPhoto(photo);
    } catch {
      if (id === attempt) fail();
    }
  });

  document.querySelector("#close-camera").addEventListener("click", stop);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    stop();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && dialog.open) stop();
  });
  window.addEventListener("pagehide", stop);
}
