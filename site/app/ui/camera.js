import { t } from "./language.js";
// The native camera picker stays available even if a browser advertises
// ImageCapture but the device cannot take a still photo through it.
export function setupCamera(onPhoto, onFailure) {
  const button = document.querySelector("#live");
  const dialog = document.querySelector("#viewfinder");
  const video = dialog.querySelector("video");
  const shutter = document.querySelector("#shutter");
  const light = document.querySelector("#light");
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
    const tip = t("Keep the dots in focus and hold the camera parallel to the surface.");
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
      if (level < 36) message = t("It’s dark. Add light from the top edge and keep the flash off.");
      if (level > 247) message = t("Try moving the light to reduce glare.");
      if (guidance.textContent !== message) guidance.textContent = message;
    }, 1200);
  }

  function stop() {
    ++attempt;
    clearTimeout(timer);
    clearInterval(lighting);
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
    dialog.close();
  }

  function fail() {
    stop();
    onFailure(t("Live camera unavailable. Check camera access, use Take photo or import a photo."));
  }

  button.hidden = false;
  button.addEventListener("click", async () => {
    const id = ++attempt;
    guidance.textContent = t("Waiting for camera access…");
    shutter.disabled = true;
    light.hidden = true;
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
      const [track] = stream.getVideoTracks();
      track.addEventListener("ended", () => {
        if (id === attempt) fail();
      });
      const capabilities = track.getCapabilities?.();
      if (capabilities?.focusMode?.includes("continuous")) {
        await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
        if (id !== attempt) return;
      }
      light.hidden = !capabilities?.torch;
      light.setAttribute("aria-pressed", "false");
      video.srcObject = stream;
      await video.play();
      if (id !== attempt) return;
      checkLight();
      shutter.disabled = false;
    } catch {
      if (id === attempt) fail();
    }
  });

  light.addEventListener("click", async () => {
    const id = attempt;
    const torch = light.getAttribute("aria-pressed") !== "true";
    try {
      await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch }] });
      if (id === attempt) light.setAttribute("aria-pressed", String(torch));
    } catch {
      if (id === attempt)
        guidance.textContent = t("Flashlight unavailable. Use a lamp at the top edge instead.");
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
  dialog.addEventListener("cancel", stop);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && dialog.open) stop();
  });
  window.addEventListener("pagehide", stop);
}
