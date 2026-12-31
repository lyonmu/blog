export {};

function bindUniverse(nodes: HTMLAnchorElement[], signal: AbortSignal) {
  const toggle = document.querySelector<HTMLButtonElement>(
    "[data-universe-toggle]"
  );
  if (!toggle || !nodes.length) return;
  const root = document.querySelector<HTMLElement>("[data-universe]")!;
  const status = document.querySelector<HTMLElement>("[data-scene-status]")!;
  const directory = document.querySelector<HTMLDetailsElement>(
    "[data-tag-directory]"
  )!;
  let scene: AbortController | undefined;

  const close = (message = "") => {
    scene?.abort();
    scene = undefined;
    root.hidden = true;
    directory.open = true;
    toggle.setAttribute("aria-expanded", "false");
    toggle.textContent = "查看 3D 星图";
    status.hidden = !message;
    status.textContent = message;
  };
  toggle.hidden = false;
  toggle.addEventListener(
    "click",
    async () => {
      if (scene) return close();
      scene = new AbortController();
      const sceneSignal = scene.signal;
      toggle.setAttribute("aria-expanded", "true");
      toggle.textContent = "收起星图";
      status.textContent = "正在加载星图…";
      status.hidden = false;
      try {
        const { mountUniverse } = await import("./tagUniverse");
        if (sceneSignal.aborted) return;
        status.hidden = true;
        root.hidden = false;
        mountUniverse(root, nodes, sceneSignal, close);
      } catch {
        if (!sceneSignal.aborted)
          close("星图加载失败，请刷新重试或使用下方标签列表。");
      }
    },
    { signal }
  );
  signal.addEventListener("abort", () => close(), { once: true });
}

let cleanup = () => {};
function initTags() {
  cleanup();
  const field = document.querySelector<HTMLElement>("[data-tag-field]");
  if (!field) return;
  const nodes = [
    ...field.querySelectorAll<HTMLAnchorElement>("[data-tag-node]"),
  ];
  const dots = nodes.map(node => node.querySelector<HTMLElement>(".tag-dot")!);
  const matrix = field.querySelector<HTMLElement>(".tag-matrix")!;
  const name = document.querySelector<HTMLElement>("[data-tag-name]");
  const count = document.querySelector<HTMLElement>("[data-tag-count]");
  const controller = new AbortController();
  const { signal } = controller;
  bindUniverse(nodes, signal);

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let animations: Animation[] = [];
  let visible = false;
  const stop = () => {
    animations.forEach(animation => animation.cancel());
    animations = [];
  };
  const wave = (from?: number) => {
    stop();
    if (
      signal.aborted ||
      reduced.matches ||
      !dots.length ||
      document.hidden ||
      !visible
    )
      return;
    const columns = Math.min(
      dots.length,
      getComputedStyle(matrix).gridTemplateColumns.split(" ").length
    );
    const x = from === undefined ? (columns - 1) / 2 : from % columns;
    const y =
      from === undefined
        ? (Math.ceil(dots.length / columns) - 1) / 2
        : Math.floor(from / columns);
    animations = dots.map((dot, index) => {
      const distance = Math.hypot(
        (index % columns) - x,
        Math.floor(index / columns) - y
      );
      return dot.animate(
        [
          { transform: "scale(1)", opacity: 0.65 },
          { transform: "scale(1.65)", opacity: 1, offset: 0.32 },
          { transform: "scale(1)", opacity: 0.65 },
        ],
        { duration: 950, delay: distance * 65, easing: "ease-in-out" }
      );
    });
  };
  nodes.forEach((node, index) => {
    const select = () => {
      if (name) name.textContent = node.dataset.name ?? "";
      if (count) count.textContent = `${node.dataset.count} 篇文章`;
      wave(index);
    };
    node.addEventListener(
      "pointerenter",
      event => {
        if (event.pointerType !== "touch") select();
      },
      { signal }
    );
    node.addEventListener("focus", select, { signal });
  });
  const observer = new IntersectionObserver(entries => {
    visible = entries[0]?.isIntersecting ?? false;
    if (visible) wave();
    else stop();
  });
  observer.observe(field);
  reduced.addEventListener("change", () => wave(), { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      for (const animation of animations) {
        if (document.hidden && animation.playState === "running")
          animation.pause();
        else if (!document.hidden && animation.playState === "paused")
          animation.play();
      }
    },
    { signal }
  );
  cleanup = () => {
    controller.abort();
    observer.disconnect();
    stop();
  };
}
document.addEventListener("astro:page-load", initTags);
document.addEventListener("astro:before-swap", () => cleanup());
