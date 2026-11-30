import { animate, type JSAnimation } from "animejs";

let cleanup = () => {};

function initMotion() {
  cleanup();
  if (!document.querySelector('[data-layout="index"]')) return;

  sessionStorage.setItem("backUrl", "/");

  const hero = document.querySelector("[data-hero]");
  if (!hero) return;

  const controller = new AbortController();
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  let entrance: JSAnimation | undefined;

  const updateEntrance = () => {
    entrance?.revert();
    entrance = preference.matches
      ? undefined
      : animate(hero, {
          opacity: [0, 1],
          y: [12, 0],
          duration: 550,
          ease: "outQuad",
        });
  };

  preference.addEventListener("change", updateEntrance, {
    signal: controller.signal,
  });
  updateEntrance();

  cleanup = () => {
    controller.abort();
    entrance?.revert();
  };
}
document.addEventListener("astro:page-load", initMotion);
document.addEventListener("astro:before-swap", () => cleanup());
