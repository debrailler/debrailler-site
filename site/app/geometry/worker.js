import { detect } from "./detector.js";

globalThis.onmessage = ({ data }) => {
  globalThis.postMessage(detect(data));
};
