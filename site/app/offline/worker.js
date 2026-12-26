const scope = new URL("../", import.meta.url);
const script = new URL("sw.js", scope).href;
let registration;

function activeWorker() {
  const worker = navigator.serviceWorker.controller;
  if (worker?.scriptURL === script) return worker;
}

async function register() {
  const workers = navigator.serviceWorker;
  // Chromium bypasses the worker on a forced navigation. register() alone
  // can return an old active worker before it discovers the new release.
  // Check for an update only on this uncontrolled path. Ordinary launches
  // (including offline ones) use the controller without a network round trip.
  let result = await workers.getRegistration(scope.href);
  if (result?.scope !== scope.href || result.active?.scriptURL !== script) {
    result = await workers.register(script, { scope: scope.href, updateViaCache: "none" });
  } else if (!result.installing && !result.waiting && result.active.state === "activated") {
    // A soft update queued by Chromium can delay update() even when nothing
    // changed. An older worker answers a status query without "claimed".
    const { claimed } = await ask(result.active, { reconnect: true }, 3_000);
    if (!claimed) await result.update();
  }
  if (activeWorker()) return activeWorker();
  const candidate = result.installing ?? result.waiting ?? result.active;
  return new Promise((resolve, reject) => {
    let timer;
    function done() {
      clearTimeout(timer);
      workers.removeEventListener("controllerchange", check);
      candidate?.removeEventListener("statechange", check);
    }
    function failed() {
      done();
      reject(
        new Error(
          "Could not save the reader for offline use. Check your connection and free space, then retry.",
        ),
      );
    }
    function check() {
      if (activeWorker()) {
        done();
        resolve(activeWorker());
        return;
      }
      if (!candidate || candidate.state === "redundant") return failed();

      // Only an actual controller can serve verified assets. Let new installs
      // finish normally. Don't wait a minute for an update blocked by a tab.
      clearTimeout(timer);
      timer = setTimeout(failed, candidate.state === "installing" ? 60_000 : 3_000);
    }
    workers.addEventListener("controllerchange", check);
    candidate?.addEventListener("statechange", check);
    check();
  });
}

export async function initOffline() {
  if (!navigator.serviceWorker || !window.caches || !crypto.subtle) {
    throw new Error("The reader needs HTTPS or localhost and browser storage.");
  }
  if (activeWorker()) return activeWorker();
  registration ??= register().finally(() => {
    registration = undefined;
  });
  return registration;
}

function ask(worker, request, timeout) {
  const { port1, port2 } = new MessageChannel();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      port1.close();
      reject(new Error("The offline reader didn't respond. Please reload and try again."));
    }, timeout);
    port1.onmessage = ({ data }) => {
      clearTimeout(timer);
      port1.close();
      if (data.error) reject(new Error(data.error));
      else resolve(data);
    };
    worker.postMessage({ type: "debrailler-status", ...request }, [port2]);
  });
}

export async function readBuild(repair = false) {
  return ask(await initOffline(), { repair }, 60_000);
}
