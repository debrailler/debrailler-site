const scope = new URL("../", import.meta.url);
const script = new URL("sw.js", scope).href;
let registration;

function activeWorker() {
  const worker = navigator.serviceWorker.controller;
  if (worker?.scriptURL === script) return worker;
}

async function register() {
  const workers = navigator.serviceWorker;
  const result = await workers.register(script, { scope: scope.href, updateViaCache: "none" });
  if (activeWorker()) return activeWorker();
  const candidate = result.installing ?? result.waiting ?? result.active;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(failed, 60_000);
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
      } else if (!candidate || candidate.state === "redundant") failed();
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

export async function readBuild(repair = false) {
  const worker = await initOffline();
  const { port1, port2 } = new MessageChannel();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      port1.close();
      reject(new Error("The offline reader didn't respond. Please reload and try again."));
    }, 60_000);
    port1.onmessage = ({ data }) => {
      clearTimeout(timer);
      port1.close();
      if (data.error) reject(new Error(data.error));
      else resolve(data);
    };
    worker.postMessage({ type: "debrailler-status", repair }, [port2]);
  });
}
