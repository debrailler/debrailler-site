// The native camera picker stays available even if a browser advertises
// ImageCapture but the device cannot take a still photo through it.
export function setupCamera(onPhoto, onFailure) {
  const button = document.querySelector("#live");
  const dialog = document.querySelector("#viewfinder");
  const video = dialog.querySelector("video");
  const shutter = document.querySelector("#shutter");
  const light = document.querySelector("#light");
  const guidance = document.querySelector("#guidance");
  if (!navigator.mediaDevices?.getUserMedia || !globalThis.ImageCapture) return;

  let stream;
  let attempt = 0;
  let timer;

  function stop() {
    ++attempt;
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
    dialog.close();
  }

  function fail() {
    stop();
    onFailure("Live camera unavailable. Check camera access, use Take photo or import a photo.");
  }

  button.hidden = false;
  button.addEventListener("click", async () => {
    const id = ++attempt;
    guidance.textContent = "Waiting for camera access…";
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
      guidance.textContent = "Keep the dots in focus and hold the camera parallel to the surface.";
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
        guidance.textContent = "The light is unavailable. Try more light from one side.";
    }
  });

  shutter.addEventListener("click", async () => {
    const id = attempt;
    shutter.disabled = true;
    guidance.textContent = "Taking photo…";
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
