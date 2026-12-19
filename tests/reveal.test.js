import { test } from "node:test";
import assert from "node:assert/strict";
import { emboss, WIDTH, HEIGHT } from "../site/scripts/braille/layout.js";
import { recognize } from "../site/scripts/braille/recognition.js";
import {
  planOpening,
  planReveal,
  pullProgress,
  EDIT_RISE,
} from "../site/scripts/rendering/reveal.js";
import { samples, readers } from "./samples.js";

test("the camera moves continuously from 1.65 to 2.78 seconds", () => {
  assert.equal(pullProgress(1650), 0);
  assert.equal(pullProgress(2215), 0.5);
  assert.equal(pullProgress(3000), 1);
  for (let ms = 1650; ms < 2780; ms++) assert.ok(pullProgress(ms) < pullProgress(ms + 1));
});

for (const mode of readers) {
  test(`${mode} focuses on an occupied cell and settles every dot before pulling back`, () => {
    const texts = [
      ...samples.map(([text]) => text),
      "a",
      "\n\n\nA",
      "Y".repeat(48),
      " ".repeat(46) + "b",
    ];
    for (const text of texts) {
      const page = emboss(text, mode);
      const before = structuredClone(page);
      const plan = planOpening(page);
      assert.deepEqual(plan, planOpening(page));
      assert.deepEqual(page, before);
      assert.equal(plan.delays.length, page.dots.length);
      assert.equal(Math.min(...plan.delays), 0);
      const first = page.dots[plan.delays.indexOf(0)];
      assert.ok(Math.abs(first.x - WIDTH / 2 - plan.focus.x) < plan.focus.span / 2);
      assert.ok(Math.abs(first.y - HEIGHT / 2 - plan.focus.y) < plan.focus.span / 4);
      assert.equal(plan.rise, 620);
      assert.equal(plan.duration, 2780);
      assert.equal(pullProgress(Math.max(...plan.delays) + plan.rise), 0);
      assert.equal(pullProgress(plan.duration), 1);
    }

    const hello = emboss("Hello, world!", mode);
    assert.deepEqual(
      planOpening(hello).delays.slice(20, 30),
      [682, 989, 451, 218, 0, 594, 383, 850, 679, 1020],
    );
  });

  test(`${mode} shuffles the edited dots without moving the retained ones`, () => {
    for (const text of ["Hello, world!", "Room 204!", "Y".repeat(48)]) {
      const page = emboss(text, mode);
      const before = structuredClone(page);
      const plan = planReveal(page);
      const starts = [...new Set(plan.delays)].sort((a, b) => a - b);
      const order = page.dots
        .map((dot, index) => ({ ...dot, delay: plan.delays[index] }))
        .sort((a, b) => a.delay - b.delay);
      assert.deepEqual(plan, planReveal(page));
      assert.deepEqual(page, before);
      assert.equal(recognize(page).text, text);
      assert.equal(starts[0], 0);
      assert.equal(plan.duration, starts.at(-1) + EDIT_RISE);
      assert.ok(starts.slice(1).every((time, index) => time - starts[index] >= 59.99));
      assert.ok(plan.duration <= 3920);
      assert.equal(starts.length, Math.min(page.dots.length, 61));
      assert.ok(starts.every((time) => plan.delays.filter((delay) => delay === time).length <= 5));
      assert.ok(order.some((dot, i) => i > 0 && dot.x < order[i - 1].x));
      assert.ok(order.some((dot, i) => i > 0 && dot.x > order[i - 1].x));

      const retained = new Set(page.dots.slice(1).map((dot) => dot.id));
      assert.deepEqual(
        planReveal(page, retained).delays,
        page.dots.map((_, i) => (i === 0 ? 0 : -1)),
      );
      retained.add(page.dots[0].id);
      assert.equal(planReveal(page, retained).duration, 0);
    }
  });
}
