import { createRuntime } from "./runtime.js";

// One detector request at a time. The parent worker is the sole owner of this
// child. Terminating the parent on abort also terminates its dedicated workers.
async function start(urls) {
  let child;
  function exchange(job, transfer = [], timeout = 180000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail(new Error("Sign detector stopped responding.")), timeout);
      function fail(error) {
        clearTimeout(timer);
        reject(error);
      }
      child.onerror = (event) => {
        event.preventDefault();
        fail(new Error("Unable to start sign detector."));
      };
      child.onmessageerror = () => fail(new Error("Invalid detector response."));
      child.onmessage = ({ data }) => {
        clearTimeout(timer);
        if (data.error) fail(Object.assign(new Error(data.error), { asset: data.asset }));
        else resolve(data);
      };
      try {
        child.postMessage(job, transfer);
      } catch (error) {
        fail(error);
      }
    });
  }
  try {
    child = new Worker(new URL("./detector-worker.js", import.meta.url), { type: "module" });
    const { ready } = await exchange({ urls }, [], 30000);
    if (!ready) throw new Error("Sign detector unavailable.");
  } catch (error) {
    child?.terminate();
    if (error.asset) throw error;
    // Some engines expose Worker on the window only, or refuse subworkers.
    // No input has been transferred, so the existing worker can run directly.
    return;
  }
  return {
    async predict(input, width, height) {
      return exchange({ input, width, height }, [input.buffer]);
    },
    async release() {
      try {
        const reply = await exchange({ finish: true }, [], 5000);
        if (!reply.finished) throw new Error("Invalid detector response.");
      } finally {
        child.terminate();
      }
    },
    terminate() {
      child.terminate();
    },
  };
}

export async function createSignRuntime(urls, timings) {
  let detector = await start(urls);
  const local = () => createRuntime("wasm", urls, timings, 1);
  if (!detector) return local();
  let reader;
  return {
    async select(model) {
      if (detector) {
        if (model === "stage1") return;
        await detector.release();
        detector = undefined;
        reader = await local();
      }
      await reader.select(model);
    },
    async run(model, input, width, height) {
      if (!detector) return reader.run(model, input, width, height);
      const reply = await detector.predict(input, width, height);
      Object.assign(timings, reply.timings);
      return reply.output;
    },
    async dispose() {
      detector?.terminate();
      await reader?.dispose();
    },
  };
}
