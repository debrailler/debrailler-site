importScripts("./generated/offline/index.js");

const { shell, release, manifestPath, manifest } = self.DEBRAILLER;
const scope = self.registration.scope;
const prefix = "debrailler:" + new URL(scope).pathname + ":";
const shellName = prefix + "shell:" + release;
const cacheName = prefix + "assets";
const pack = new URL(".", new URL(manifestPath, scope));
const paths = new Map(
  Object.entries(shell).map(([path, integrity]) => [new URL(path, scope).href, integrity]),
);
const assets = new Map(
  Object.values(manifest.files).map((file) => [new URL(file.path, pack).href, file]),
);

async function restore(cache, url) {
  const response = await fetch(url, {
    integrity: paths.get(url),
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
  });
  if (!response.ok) throw new Error("Missing reader file: " + url);
  await cache.put(url, response);
}

async function checkShell(repair) {
  const cache = await caches.open(shellName);
  const existing = new Set((await cache.keys()).map((request) => request.url));
  const missing = [...paths.keys()].filter((url) => !existing.has(url));
  if (!repair) return !missing.length;
  // Keep shell installation bounded, including when a hard reload updates
  // the app. Model downloads remain separate and strictly sequential.
  for (let i = 0; i < missing.length; i += 4) {
    await Promise.all(missing.slice(i, i + 4).map((url) => restore(cache, url)));
  }
  return true;
}

self.addEventListener("install", (event) => {
  event.waitUntil(checkShell(true));
});

// No skipWaiting. Open readers finish on their own version of the shell,
// worker and model URLs. The new worker activates after those tabs close.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      for (const name of await caches.keys()) {
        if (name.startsWith(prefix + "shell:") && name !== shellName) await caches.delete(name);
      }
    })(),
  );
});

// A forced reload can bypass an already active worker. Only reclaim the
// network-loaded page if its origin still serves this exact release. The
// index from buildOffline covers every shell file, the pack and sw.js.
// Any change falls through to the browser's normal update lifecycle.
async function reconnect(client) {
  if (client?.type !== "window" || !client.url.startsWith(scope)) return false;
  const index = await fetch("./generated/offline/index.js", {
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
  });
  if (
    !index.ok ||
    (await index.text()) !== "self.DEBRAILLER = " + JSON.stringify(self.DEBRAILLER) + ";\n"
  )
    return false;
  if (self.registration.installing || self.registration.waiting) return false;
  await self.clients.claim();
  return true;
}

self.addEventListener("message", (event) => {
  if (event.data?.type !== "debrailler-status" || !event.ports[0]) return;
  event.waitUntil(
    (async () => {
      const port = event.ports[0];
      try {
        if (event.data.reconnect) {
          port.postMessage({ claimed: await reconnect(event.source) });
          return;
        }
        const shellReady = await checkShell(event.data.repair);
        port.postMessage({ shellReady, cacheName, manifest, pack: pack.href });
      } catch (error) {
        port.postMessage({ error: error.message });
      }
    })(),
  );
});

async function fromShell(url) {
  const cache = await caches.open(shellName);
  const response = await cache.match(url);
  if (response) return response;
  await restore(cache, url);
  return cache.match(url);
}

async function fromPack(file) {
  const cache = await caches.open(cacheName);
  const response = await cache.match(new URL("objects/" + file.sha256, scope));
  // No network fallback here. Only the download path verifies file contents.
  if (
    response?.status !== 200 ||
    !response.body ||
    response.headers.get("Content-Type") !== file.type ||
    response.headers.get("X-Debrailler-SHA256") !== file.sha256 ||
    response.headers.get("Content-Length") !== String(file.bytes)
  ) {
    return new Response("Download this reader again.", { status: 503 });
  }
  // Objects may predate an isolated deployment. Upgrade headers on read
  // without cloning, buffering or redownloading the verified stream.
  if (
    response.headers.get("Cross-Origin-Embedder-Policy") !== "require-corp" ||
    response.headers.get("Cross-Origin-Resource-Policy") !== "same-origin"
  ) {
    const headers = new Headers(response.headers);
    headers.set("Cross-Origin-Embedder-Policy", "require-corp");
    headers.set("Cross-Origin-Resource-Policy", "same-origin");
    return new Response(response.body, { headers });
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    url.search = "";
    if (url.pathname.endsWith("/")) url.pathname += "index.html";
  }
  if (paths.has(url.href)) {
    event.respondWith(fromShell(url.href));
  } else if (assets.has(url.href) && !request.headers.has("X-Debrailler-Download")) {
    event.respondWith(fromPack(assets.get(url.href)));
  }
});
