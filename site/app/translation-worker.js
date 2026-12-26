import { translate, suggestTable } from "./engine/decoder/index.js";

globalThis.onmessage = async ({ data }) => {
  const { action, cells, language, urls } = data;
  try {
    const decode = action === "suggest" ? suggestTable : translate;
    globalThis.postMessage({ value: await decode(cells, language, urls) });
  } catch {
    globalThis.postMessage({ error: true });
  }
};
