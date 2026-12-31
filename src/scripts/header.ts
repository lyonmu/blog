export {};

let controller: AbortController | undefined;

function initHeader() {
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  const header = document.getElementById("main-header")!;
  const nav = document.getElementById("top-nav-wrap")!;
  const border = document.getElementById("header-border")!;
  const button = document.getElementById("menu-btn")!;
  const menu = document.getElementById("mobile-menu")!;

  function updateScroll() {
    // Keep the current state between thresholds to avoid toggling on small scrolls.
    if (window.scrollY >= 8 && window.scrollY <= 64) return;
    const scrolled = window.scrollY > 64;
    header.classList.toggle("header-scrolled", scrolled);
    nav.classList.toggle("sm:py-5", !scrolled);
    nav.classList.toggle("sm:py-3", scrolled);
    border.classList.toggle("opacity-0", !scrolled);
    border.classList.toggle("opacity-100", scrolled);
  }
  window.addEventListener("scroll", updateScroll, { passive: true, signal });
  updateScroll();

  function setOpen(open: boolean) {
    button.setAttribute("aria-expanded", String(open));
    button.setAttribute("aria-label", open ? "Close Menu" : "Open Menu");
    menu.classList.toggle("is-open", open);
    menu.setAttribute("aria-hidden", String(!open));
  }
  const isOpen = () => button.getAttribute("aria-expanded") === "true";
  button.addEventListener("click", () => setOpen(!isOpen()), { signal });
  menu.querySelectorAll("a, .mobile-menu-backdrop").forEach(element => {
    element.addEventListener("click", () => setOpen(false), { signal });
  });
  document.addEventListener(
    "keydown",
    event => {
      if (event.key === "Escape" && isOpen()) {
        button.focus();
        setOpen(false);
      }
    },
    { signal }
  );
}

document.addEventListener("astro:page-load", initHeader);
document.addEventListener("astro:before-swap", () => controller?.abort());
