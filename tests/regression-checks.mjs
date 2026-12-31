import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";

const searchScript = await readFile("src/scripts/search.ts", "utf8");
const postLayout = await readFile("src/layouts/PostLayout.astro", "utf8");
const layout = await readFile("src/layouts/BaseLayout.astro", "utf8");
const themeScript = await readFile("src/scripts/theme.ts", "utf8");
const mermaidScript = await readFile("src/scripts/mermaid.ts", "utf8");

assert.match(layout, /<ClientRouter\s*\/>/, "Astro owns page-load ordering");
assert.doesNotMatch(layout, /scripts\/(mermaid|tags\/(index|universe))\.ts/);
assert.match(
  postLayout,
  /<script src="\.\.\/scripts\/mermaid\.ts"><\/script>/,
  "only article pages should load the Mermaid bootstrap"
);
assert.match(layout, /const initialColorScheme = "light"/);
assert.match(themeScript, /const initialColorScheme = "light"/);

function execute(source, globals) {
  const code = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText;
  const events = new Map();
  const context = vm.createContext({
    exports: {},
    ...globals,
    document: {
      ...globals.document,
      addEventListener(name, listener) {
        const listeners = events.get(name) ?? [];
        listeners.push(listener);
        events.set(name, listeners);
      },
    },
  });
  vm.runInContext(code, context);
  return {
    context,
    emit: name => Promise.all((events.get(name) ?? []).map(fn => fn())),
  };
}

function searchHarness({ failImport = false } = {}) {
  const instances = [];
  const input = new EventTarget();
  const clear = new EventTarget();
  const dialog = Object.assign(new EventTarget(), {
    querySelector: () => null,
    close() {},
  });
  let container = {
    textContent: "",
    querySelector: selector => (selector.endsWith("-input") ? input : clear),
  };
  const location = new URL("https://example.com/search/?q=Envoy");
  const storage = new Map();
  const app = execute(searchScript, {
    URL,
    URLSearchParams,
    AbortController,
    location,
    history: {
      state: {},
      replaceState(_state, _title, url) {
        location.href = new URL(url).href;
      },
    },
    sessionStorage: { setItem: (key, value) => storage.set(key, value) },
    document: {
      getElementById: id => (id === "pagefind-search" ? container : null),
      querySelector: selector => (selector === "#search-modal" ? dialog : null),
      querySelectorAll: () => [],
    },
    require(name) {
      assert.equal(
        name,
        "@pagefind/default-ui",
        "search must load the bundled Pagefind UI"
      );
      if (failImport) throw new Error("Network unavailable");
      return {
        PagefindUI: class {
          constructor(options) {
            this.options = options;
            this.destroyed = false;
            instances.push(this);
          }
          triggerSearch(query) {
            this.query = query;
          }
          destroy() {
            this.destroyed = true;
          }
        },
      };
    },
  });
  return {
    ...app,
    instances,
    storage,
    input,
    clear,
    get container() {
      return container;
    },
    removeContainer() {
      container = null;
    },
  };
}

// Direct entry and subsequent Astro navigation both initialize a working search.
{
  const app = searchHarness();
  await app.emit("astro:page-load");
  assert.equal(app.instances.length, 1);
  const first = app.instances[0];
  assert.equal(first.query, "Envoy", "query-string searches must be restored");
  assert.equal(first.options.showImages, false);
  assert.equal(first.options.showSubResults, true);
  app.input.value = "Redis";
  app.input.dispatchEvent(new Event("input"));
  assert.equal(app.storage.get("backUrl"), "/search/?q=Redis");
  app.clear.dispatchEvent(new Event("click"));
  assert.equal(app.storage.get("backUrl"), "/search/");
  await app.emit("astro:before-swap");
  assert.equal(
    first.destroyed,
    true,
    "navigation must destroy the old Pagefind instance"
  );
  await app.emit("astro:page-load");
  assert.equal(app.instances.length, 2);
  assert.equal(app.instances.filter(instance => !instance.destroyed).length, 1);
}

// Repeated page-load events during the async import may not create duplicate UIs.
{
  const app = searchHarness();
  await Promise.all([app.emit("astro:page-load"), app.emit("astro:page-load")]);
  assert.equal(
    app.instances.length,
    1,
    "only the latest pending initialization may mount"
  );
}
{
  const app = searchHarness();
  const pending = app.emit("astro:page-load");
  await app.emit("astro:before-swap");
  app.removeContainer();
  await pending;
  assert.equal(
    app.instances.length,
    0,
    "a stale import must not mount after navigation"
  );
  await app.emit("astro:page-load");
  assert.equal(
    app.instances.length,
    0,
    "non-search pages must not mount Pagefind"
  );
}
{
  const app = searchHarness({ failImport: true });
  await app.emit("astro:page-load");
  assert.equal(app.container.textContent, "搜索暂时无法加载，请刷新重试。");
}

function mermaidHarness() {
  const source = "graph TD; A-->B";
  const diagram = {
    dataset: {},
    textContent: source,
    processed: true,
    removeAttribute(name) {
      assert.equal(name, "data-processed");
      this.processed = false;
    },
  };
  const observers = [];
  const visibility = [];
  const themes = [];
  let runs = 0;
  let diagrams = [diagram];
  const root = { dataset: { theme: "light" } };
  const app = execute(mermaidScript, {
    document: { documentElement: root, querySelectorAll: () => diagrams },
    IntersectionObserver: class {
      constructor(callback) {
        this.callback = callback;
        visibility.push(this);
      }
      observe(target) {
        assert.equal(target, diagram);
      }
      disconnect() {
        this.disconnected = true;
      }
    },
    MutationObserver: class {
      constructor(callback) {
        this.callback = callback;
        observers.push(this);
      }
      observe(target, options) {
        assert.equal(target, root);
        assert.equal(options.attributeFilter[0], "data-theme");
      }
      disconnect() {
        this.disconnected = true;
      }
    },
    require(name) {
      assert.equal(name, "mermaid");
      return {
        default: {
          initialize(options) {
            themes.push(options.theme);
            assert.equal(options.securityLevel, "strict");
          },
          async run({ nodes }) {
            for (const node of nodes) {
              assert.equal(
                node.textContent,
                source,
                "rerenders must restore original Mermaid source"
              );
              assert.equal(
                node.processed,
                false,
                "rerenders must reset processed state"
              );
              node.textContent = "<svg>rendered</svg>";
              node.processed = true;
            }
            runs++;
          },
        },
      };
    },
  });
  return {
    ...app,
    diagram,
    observers,
    visibility,
    intersect: (isIntersecting = true) =>
      visibility.at(-1).callback([{ isIntersecting }]),
    themes,
    root,
    get runs() {
      return runs;
    },
    removeDiagrams() {
      diagrams = [];
    },
    flush: () => vm.runInContext("queue", app.context),
  };
}
{
  const app = mermaidHarness();
  await app.emit("astro:page-load");
  app.intersect(false);
  await app.flush();
  assert.equal(
    app.themes.length,
    0,
    "offscreen diagrams must not load Mermaid"
  );
  app.intersect();
  await app.flush();
  assert.equal(app.visibility[0].disconnected, true);
  assert.equal(app.runs, 1);
  assert.equal(app.diagram.dataset.mermaidSource, "graph TD; A-->B");
  app.root.dataset.theme = "dark";
  app.observers[0].callback();
  await app.flush();
  assert.deepEqual(app.themes, ["default", "dark"]);
  await app.emit("astro:before-swap");
  assert.equal(app.observers[0].disconnected, true);
  await app.emit("astro:page-load");
  app.intersect();
  await app.flush();
  assert.equal(
    app.runs,
    3,
    "return navigation must rerender from saved source"
  );
  await app.emit("astro:before-swap");
  app.removeDiagrams();
  await app.emit("astro:page-load");
  await app.flush();
  assert.equal(app.runs, 3, "pages without diagrams must not invoke Mermaid");
}
{
  const app = mermaidHarness();
  await app.emit("astro:page-load");
  await app.emit("astro:before-swap");
  assert.equal(app.visibility[0].disconnected, true);
  app.intersect();
  await app.flush();
  assert.equal(app.runs, 0, "stale intersections must not start rendering");
}
{
  const app = mermaidHarness();
  await app.emit("astro:page-load");
  app.intersect();
  await app.emit("astro:before-swap");
  await app.flush();
  assert.equal(
    app.runs,
    0,
    "stale async Mermaid work must not render after navigation"
  );
}
