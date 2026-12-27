import { api } from "./api";
import { hextechLoader } from "./loader";

let dispose: (() => void) | undefined;

export function startLoader(): void {
  const loader = document.querySelector<HTMLElement>("#startup-animation");
  if (loader) dispose = hextechLoader(loader);
}

function stopLoader(): void {
  dispose?.();
  dispose = undefined;
}

/** Limit startup to the first viewport. Do not traverse every SVG node and pseudo-element. */
export async function revealApp(): Promise<void> {
  const urls = new Set<string>();
  const images: Promise<unknown>[] = [];
  for (const el of document.querySelectorAll<HTMLElement>("#laV1 img, #laV1 .scene")) {
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.bottom < 0 || rect.top >= innerHeight ||
        rect.right < 0 || rect.left >= innerWidth) continue;
    if (el instanceof HTMLImageElement) {
      if (!el.src || urls.has(el.src)) continue;
      urls.add(el.src);
      images.push(el.decode().catch(() => undefined));
    } else {
      const match = getComputedStyle(el, "::before").backgroundImage.match(/^url\(["']?(.*?)["']?\)$/);
      if (!match || urls.has(match[1])) continue;
      urls.add(match[1]);
      const image = new Image();
      image.src = match[1];
      images.push(image.decode().catch(() => undefined));
    }
  }
  // An unavailable decoration must never block access to the account list.
  let deadline: number | undefined;
  await Promise.race([
    Promise.all([document.fonts.ready, ...images]),
    new Promise(resolve => { deadline = window.setTimeout(resolve, 600); }),
  ]);
  clearTimeout(deadline);
  // Hidden or minimized WebViews can suspend animation frames indefinitely.
  await new Promise<void>(resolve => {
    const timer = window.setTimeout(resolve, 160);
    requestAnimationFrame(() => { clearTimeout(timer); resolve(); });
  });
  document.querySelectorAll(".card.enter, .card.enter-stagger").forEach(card => card.classList.remove("enter", "enter-stagger"));
  stopLoader();
  document.body.classList.add("ready");
  document.body.setAttribute("aria-busy", "false");
  document.querySelector("#startup-loader")?.remove();
  void api.appReady().catch(error => console.error("Update health could not be recorded", error));
}

export function failStartup(error: unknown): void {
  stopLoader();
  console.error("League Accounts startup failed", error);
  document.body.setAttribute("aria-busy", "false");
  const loader = document.querySelector<HTMLElement>("#startup-loader");
  if (loader) {
    loader.dataset.failed = "true";
    loader.removeAttribute("aria-label");
  }
  const message = document.querySelector<HTMLElement>("#startup-error");
  if (message) message.hidden = false;
}
