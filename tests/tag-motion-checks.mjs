import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";

const source = await readFile("src/scripts/motion/tags.ts", "utf8");
const events = new Map();
const animations = [];
const observer = {};
const reduced = {
  matches: false,
  addEventListener(_event, callback) {
    this.change = callback;
  },
};
const nodes = Array.from({ length: 7 }, (_, index) => ({
  dataset: { name: `tag-${index}`, count: String(index + 1) },
  querySelector: () => ({
    animate(keyframes, { delay }) {
      const animation = {
        keyframes,
        delay,
        playState: "running",
        cancel() {
          this.playState = "idle";
        },
        pause() {
          this.playState = "paused";
        },
        play() {
          this.playState = "running";
        },
      };
      animations.push(animation);
      return animation;
    },
  }),
  addEventListener(event, callback) {
    this[event] = callback;
  },
}));
const name = {};
const count = {};
const field = { querySelectorAll: () => nodes, querySelector: () => ({}) };
const document = {
  hidden: false,
  querySelector: selector =>
    ({
      "[data-tag-field]": field,
      "[data-tag-name]": name,
      "[data-tag-count]": count,
    })[selector],
  addEventListener: (event, callback) => events.set(event, callback),
};
vm.runInNewContext(
  ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText,
  {
    exports: {},
    AbortController,
    document,
    getComputedStyle: () => ({ gridTemplateColumns: "50px 50px 50px 50px" }),
    matchMedia: () => reduced,
    IntersectionObserver: class {
      constructor(callback) {
        observer.callback = callback;
      }
      observe() {}
      disconnect() {
        observer.disconnected = true;
      }
    },
  }
);
events.get("astro:page-load")();
observer.callback([{ isIntersecting: true }]);
assert.equal(animations.length, nodes.length);
assert.ok(animations[1].delay < animations[0].delay);
assert.equal(animations[1].delay, animations[2].delay);
nodes[2].focus();
assert.equal(name.textContent, "tag-2");
assert.equal(count.textContent, "3 篇文章");
assert.equal(animations[0].playState, "idle");
assert.equal(animations[9].delay, 0);
assert.equal(animations[9].keyframes[1].transform, "scale(1.65)");
document.hidden = true;
events.get("visibilitychange")();
assert.equal(animations[9].playState, "paused");
document.hidden = false;
events.get("visibilitychange")();
assert.equal(animations[9].playState, "running");
reduced.matches = true;
reduced.change();
assert.equal(animations[9].playState, "idle");
nodes[3].focus();
assert.equal(animations.length, 2 * nodes.length);
assert.equal(name.textContent, "tag-3");
reduced.matches = false;
reduced.change();
assert.equal(animations.at(-1).playState, "running");
events.get("astro:before-swap")();
assert.equal(observer.disconnected, true);
assert.equal(animations.at(-1).playState, "idle");
