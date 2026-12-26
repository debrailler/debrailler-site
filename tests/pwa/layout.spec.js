import { test, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { preview } from "./preview.js";

// Measure the visible text itself, including recent input. The standard
// cumulative layout shift score ignores many changes following a click.
async function record(page, trigger) {
  await page.evaluate(async () => {
    const doc = globalThis.document;
    await doc.fonts.ready;
    const frames = [];
    const shifts = [];
    const rect = ({ x, y, width, height }) => [x, y, width, height];
    const label = (node) =>
      node && [node.tagName, node.id, node.className].filter(Boolean).join(" ");
    function collect(entries) {
      for (const e of entries) {
        shifts.push({
          startTime: e.startTime,
          value: e.value,
          hadRecentInput: e.hadRecentInput,
          sources: e.sources.map((s) => ({
            node: label(s.node),
            from: rect(s.previousRect),
            to: rect(s.currentRect),
          })),
        });
      }
    }
    const observer = new globalThis.PerformanceObserver((list) => collect(list.getEntries()));
    observer.observe({ type: "layout-shift" });
    const selectors = {
      // On narrower phones, the header uses just the icon beside the guide.
      brand:
        globalThis.getComputedStyle(doc.querySelector(".brand")).fontSize === "0px"
          ? ".brand img"
          : ".brand",
      heading: "#title",
      tabs: "#mode",
      document: "#mode label:first-of-type span",
      signs: "#mode label:last-of-type span",
      capture: "#capture .primary:not([hidden])",
    };
    function measure(selector) {
      const element = doc.querySelector(selector);
      const leaf = [...element.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
      let text = null;
      if (leaf) {
        const range = doc.createRange();
        const raw = leaf.textContent;
        range.setStart(leaf, raw.length - raw.trimStart().length);
        range.setEnd(leaf, raw.trimEnd().length);
        text = rect(range.getBoundingClientRect());
      }
      let opacity = 1;
      for (let el = element; el; el = el.parentElement)
        opacity *= Number(globalThis.getComputedStyle(el).opacity);
      const style = globalThis.getComputedStyle(element);
      return {
        box: rect(element.getBoundingClientRect()),
        text,
        opacity,
        visibility: style.visibility,
        color: style.color,
        background: style.backgroundColor,
        weight: style.fontWeight,
      };
    }
    function motion() {
      return doc
        .querySelector("#mode")
        .getAnimations({ subtree: true })
        .map((animation) => {
          const effect = animation.effect;
          const target = effect.target;
          return {
            name: animation.animationName || animation.transitionProperty,
            target: label(target),
            pseudo: effect.pseudoElement,
            transform: globalThis.getComputedStyle(target, effect.pseudoElement).transform,
            progress: effect.getComputedTiming().progress,
          };
        });
    }
    function sample(source) {
      frames.push({
        time: performance.now(),
        source,
        mode: doc.querySelector("#mode :checked").value,
        motion: motion(),
        elements: Object.fromEntries(
          Object.entries(selectors).map(([key, selector]) => [key, measure(selector)]),
        ),
      });
    }
    const onChange = () => sample("changed");
    doc.addEventListener("change", onChange);
    let running = true;
    function frame() {
      if (!running) return;
      sample("raf");
      globalThis.requestAnimationFrame(frame);
    }
    globalThis.requestAnimationFrame(frame);
    globalThis.finishTrace = () => {
      running = false;
      doc.removeEventListener("change", onChange);
      collect(observer.takeRecords());
      observer.disconnect();
      return { frames, shifts };
    };
  });
  await page.waitForFunction(() => globalThis.document.fonts.status === "loaded");
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        globalThis.requestAnimationFrame(() =>
          globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve)),
        ),
      ),
  );
  if (trigger === "keyboard") await page.keyboard.press("ArrowRight");
  else await page.locator("#mode label").last().click();
  await expect(page.locator("#mode input[value=signs]")).toBeChecked();
  await expect(page.locator("#readiness")).toHaveText(/Signs reader .*MB/i);
  // Include frame-by-frame visibility through and beyond the transition.
  await page.evaluate(async () => {
    const until = performance.now() + 650;
    while (performance.now() < until)
      await new Promise((resolve) => globalThis.requestAnimationFrame(resolve));
  });
  return page.evaluate(() => globalThis.finishTrace());
}

function summarize(trace) {
  const frames = trace.frames.filter((f) => f.source === "raf");
  const spread = (xs) => Math.round(100 * (Math.max(...xs) - Math.min(...xs))) / 100;
  return Object.fromEntries(
    Object.keys(frames[0].elements).map((key) => {
      const boxes = frames.map((f) => f.elements[key]);
      const pos = boxes.map((b) => b.text || b.box);
      return [
        key,
        {
          dx: spread(pos.map((p) => p[0])),
          dy: spread(pos.map((p) => p[1])),
          centerX: spread(pos.map((p) => p[0] + p[2] / 2)),
          boxY: spread(boxes.map((b) => b.box[1])),
          minOpacity: Math.min(...boxes.map((b) => b.opacity)),
          hidden: boxes.some((b) => b.visibility !== "visible" || (b.text || b.box)[3] === 0),
        },
      ];
    }),
  );
}

test("record normal-motion reader switch positions with recent input", async () => {
  test.skip(process.env.PWA_LAYOUT !== "1", "Set PWA_LAYOUT=1 for the before/after measurement.");
  const builds = process.env.PWA_CANDIDATE === "1" ? ["preview", "candidate"] : ["preview"];
  for (const directory of builds) {
    const index = await readFile(
      "node_modules/.pwa-" + directory + "/app/generated/offline/index.js",
      "utf8",
    );
    const { release } = JSON.parse(index.trim().slice("self.DEBRAILLER = ".length, -1));
    const output = "node_modules/.pwa-layout/" + release;
    await mkdir(output, { recursive: true });
    const app = await preview({ candidate: directory === "candidate" });
    try {
      const page = await app.open();
      await page.emulateMedia({ reducedMotion: "no-preference" });
      for (const [width, height] of [
        [320, 800],
        [390, 844],
        [840, 900],
        [1280, 900],
      ]) {
        await page.setViewportSize({ width, height });
        for (const trigger of ["click", "keyboard"]) {
          const first = page.locator("#mode input[value=document]");
          if (!(await first.isChecked())) await page.locator("#mode label").first().click();
          await expect(page.locator("#readiness")).toHaveText(/Document reader .*MB/i);
          await page.mouse.move(0, 0);
          if (trigger === "keyboard") await first.focus();
          await page.evaluate(() =>
            Promise.allSettled(
              globalThis.document
                .getAnimations()
                .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
                .map((a) => a.finished),
            ),
          );
          const trace = await record(page, trigger);
          const summary = summarize(trace);
          const file = width + "-" + trigger + ".json";
          await writeFile(
            output + "/" + file,
            JSON.stringify({ release, width, height, trigger, summary, ...trace }) + "\n",
          );
          const deltas = Object.values(summary).map((s) => s.dy);
          const recent = trace.shifts.filter((s) => s.hadRecentInput).length;
          const animated = trace.frames.filter(
            (f) => f.source === "raf" && f.motion.some((m) => m.progress > 0 && m.progress < 1),
          );
          console.log(
            directory,
            width,
            trigger,
            trace.frames.length,
            "frames",
            animated.length,
            "in motion",
            recent,
            "of",
            trace.shifts.length,
            "recent, y deltas",
            deltas.join(","),
          );
          expect(trace.frames.some((f) => f.mode === "document")).toBe(true);
          expect(trace.frames.some((f) => f.mode === "signs")).toBe(true);
          if (directory === "candidate") {
            expect.soft(animated.length, "missing switch animation in " + file).toBeGreaterThan(1);
            for (const key of ["heading", "tabs", "document", "signs", "brand", "capture"]) {
              expect.soft(summary[key].dy, key + " moved during " + file).toBeLessThanOrEqual(1);
              expect
                .soft(summary[key].dx, key + " shifted horizontally during " + file)
                .toBeLessThanOrEqual(1);
              expect.soft(summary[key].hidden).toBe(false);
              expect.soft(summary[key].minOpacity).toBe(1);
            }
          }
        }
      }
      if (directory === "candidate") {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.locator("#mode label").first().click();
        await expect(page.locator("#readiness")).toHaveText(/Document reader .*MB/i);
        const reduced = await record(page, "keyboard");
        await writeFile(output + "/reduced.json", JSON.stringify(reduced) + "\n");
        expect(reduced.frames.flatMap((f) => f.motion)).toEqual([]);
      }
    } finally {
      await app.close();
    }
  }
});
