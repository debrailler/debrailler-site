import { translate, suggestTable } from "./engine/decoder/index.js";

globalThis.onmessage = async ({ data }) => {
  const { action, cells, language, urls } = data;
  try {
    if (action === "warm") {
      await translate("⠁", language, urls);
      globalThis.postMessage({ warmed: true });
      return;
    }
    const decode = action === "suggest" ? suggestTable : translate;
    globalThis.postMessage({ value: await decode(cells, language, urls) });
  } catch {
    globalThis.postMessage({ error: true });
  }
};
