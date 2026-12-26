// Cache.put consumes the only stream. Each block is hashed before it is
// enqueued, and the cache write is atomic if the stream fails or is cancelled.
class ChecksumError extends Error {}
function mismatch(file) {
  return new ChecksumError(
    "The download did not match the checksum for " + file + ". Please retry.",
  );
}

export async function download(cache, key, url, file, { signal, progress }) {
  const started = performance.now();
  const response = await fetch(url, {
    mode: "same-origin",
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    headers: { "X-Debrailler-Download": "1" },
    signal,
  });
  if (response.status !== 200 || !response.body) {
    throw new Error("Could not download " + file.path + " (HTTP " + response.status + ").");
  }

  const checked = verify(response, file, signal, progress);
  // The runtime uses the same module as a nested worker entry point.
  const headers = new Headers({
    "Content-Type": file.type,
    "Content-Length": String(file.bytes),
    "X-Debrailler-SHA256": file.sha256,
    "Cross-Origin-Embedder-Policy": "require-corp",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  const policy = response.headers.get("Content-Security-Policy");
  if (policy) headers.set("Content-Security-Policy", policy);
  try {
    await cache.put(key, new Response(checked.body, { headers }));
  } catch (error) {
    await checked.cancel().catch(() => {});
    signal?.throwIfAborted();
    throw checked.failure() ?? error;
  }
  return {
    file: file.path,
    bytes: file.bytes,
    elapsedMs: performance.now() - started,
    verifyMs: checked.verifyMs(),
  };
}

// Only audit on a model read failure. A transient failure to access the cache
// must never discard an intact model or trigger an automatic redownload.
export async function corrupt(response, file) {
  const checked = verify(response, file, undefined, () => {});
  try {
    await checked.body.pipeTo(new WritableStream());
    return false;
  } catch (error) {
    return error instanceof ChecksumError;
  }
}
function verify(response, file, signal, progress) {
  const source = response.body.getReader();
  let leftover;
  let received = 0;
  let block = 0;
  let verifyMs = 0;
  let failure;

  const body = new ReadableStream(
    {
      async pull(controller) {
        try {
          signal?.throwIfAborted();
          if (received === file.bytes) {
            if (leftover?.length || !(await source.read()).done) throw mismatch(file.path);
            controller.close();
            return;
          }
          const buffer = new Uint8Array(Math.min(file.blockSize, file.bytes - received));
          let offset = 0;
          while (offset < buffer.length) {
            if (!leftover?.length) {
              const next = await source.read();
              if (next.done) throw mismatch(file.path);
              leftover = next.value;
            }
            const count = Math.min(buffer.length - offset, leftover.length);
            buffer.set(leftover.subarray(0, count), offset);
            leftover = leftover.subarray(count);
            offset += count;
          }
          const start = performance.now();
          const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
          verifyMs += performance.now() - start;
          if (btoa(String.fromCharCode(...digest)) !== file.chunks[block++])
            throw mismatch(file.path);
          signal?.throwIfAborted();
          received += buffer.length;
          progress(received);
          controller.enqueue(buffer);
        } catch (error) {
          failure = error;
          controller.error(error);
          await source.cancel().catch(() => {});
        }
      },
      cancel: () => source.cancel(),
    },
    { highWaterMark: 0 },
  );

  return { body, failure: () => failure, cancel: () => source.cancel(), verifyMs: () => verifyMs };
}
