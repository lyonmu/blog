export {};

let controller: AbortController | undefined;

function syncSearchUrl(term: string) {
  const url = new URL(location.href);
  if (term) url.searchParams.set("q", term);
  else url.searchParams.delete("q");
  history.replaceState(history.state, "", url);
  sessionStorage.setItem("backUrl", url.pathname + url.search);
}

async function initSearch() {
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  const page = document.getElementById("pagefind-search");
  const posts = document.getElementById("posts-pagefind");
  const list = document.querySelector<HTMLElement>(
    "[data-default-posts-container]"
  );
  const dialog = document.querySelector<HTMLDialogElement>("#search-modal")!;
  const modal = document.getElementById("modal-pagefind-search")!;
  const inputs = new Map<HTMLElement, Promise<HTMLInputElement | null>>();

  async function mount(container: HTMLElement) {
    // @ts-expect-error - Pagefind does not provide UI declarations.
    const { PagefindUI } = await import("@pagefind/default-ui");
    if (signal.aborted) return null;
    container.textContent = "";
    const search = new PagefindUI({
      element: container,
      showImages: false,
      showSubResults: true,
    });
    signal.addEventListener("abort", () => search.destroy(), { once: true });
    const input = container.querySelector<HTMLInputElement>(
      ".pagefind-ui__search-input"
    )!;
    if (container === modal) return input;

    const update = (term: string) => {
      if (container === page) syncSearchUrl(term);
      else if (list) list.hidden = Boolean(term.trim());
    };
    input.addEventListener("input", () => update(input.value), { signal });
    // Pagefind clears its own field without dispatching a native input event.
    input.addEventListener(
      "keydown",
      event => {
        if (event.key === "Escape") update("");
      },
      { signal }
    );
    container
      .querySelector(".pagefind-ui__search-clear")
      ?.addEventListener("click", () => update(""), { signal });
    if (container === page) {
      const query = new URLSearchParams(location.search).get("q");
      if (query) {
        update(query);
        search.triggerSearch(query);
      }
    }
    return input;
  }

  // An idle callback, shortcut and repeated opens can overlap the same import.
  function load(container: HTMLElement) {
    const pending = inputs.get(container);
    if (pending) return pending;
    const input = mount(container).catch(() => {
      inputs.delete(container);
      if (!signal.aborted)
        container.textContent = "搜索暂时无法加载，请刷新重试。";
      return null;
    });
    inputs.set(container, input);
    return input;
  }

  async function open() {
    if (dialog.open) return;
    dialog.showModal();
    const input = await load(modal);
    if (!signal.aborted && dialog.open) input?.focus();
  }
  const close = () => dialog.close();
  document
    .querySelectorAll("[data-search-trigger]")
    .forEach(button => button.addEventListener("click", open, { signal }));
  dialog
    .querySelector("[data-search-close]")
    ?.addEventListener("click", close, { signal });
  dialog.addEventListener(
    "click",
    event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
        close();
    },
    { signal }
  );
  document.addEventListener(
    "keydown",
    async event => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k")
        return;
      event.preventDefault();
      if (dialog.open) return close();
      if (!posts) return open();
      const input = await load(posts);
      if (!signal.aborted && !dialog.open) {
        input?.focus({ preventScroll: true });
        input?.scrollIntoView({ block: "center" });
      }
    },
    { signal }
  );
  signal.addEventListener(
    "abort",
    () => {
      close();
      if (list) list.hidden = false;
    },
    { once: true }
  );

  if (page) await load(page);
  if (posts) {
    const onIdle =
      window.requestIdleCallback ?? (callback => setTimeout(callback, 1));
    onIdle(() => {
      if (!signal.aborted) void load(posts);
    });
  }
}

document.addEventListener("astro:page-load", initSearch);
document.addEventListener("astro:before-swap", () => controller?.abort());
