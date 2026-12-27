import { $ } from "./dom";
import { applyStatic } from "./i18n";
import "./window-frame.css";

interface WindowControls {
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;
  isMaximized(): Promise<boolean>;
}

// Bind the same three native actions in every view. Only the explicit Quit
// action may request a close. The title-bar X is just a popover trigger.
export function bindWindowControls(app: WindowControls) {
  const panel = $("#exit-confirm");
  const opener = $<HTMLButtonElement>('[data-win="close"]');
  const maximize = $<HTMLButtonElement>('[data-win="maximize"]');
  const minimize = $<HTMLButtonElement>('[data-win="minimize"]');
  const open = () => panel.matches(":popover-open");
  const dismiss = () => { if (open()) panel.hidePopover(); };
  const reduce = () => { dismiss(); void app.minimize(); };
  minimize.addEventListener("click", reduce);
  maximize.addEventListener("click", () => { dismiss(); void app.toggleMaximize(); });
  $('[data-exit="minimize"]').addEventListener("click", reduce);
  $('[data-exit="quit"]').addEventListener("click", () => {
    if (!open()) return;
    dismiss();
    void app.close();
  });
  // Escape cancels the shutdown prompt first, even during login. Neither
  // account shortcuts nor the underlying form should receive its keystrokes.
  window.addEventListener("keydown", event => {
    if (!open()) return;
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      dismiss();
      opener.focus({preventScroll:true});
    }
  }, true);
  window.addEventListener("blur", dismiss);
  document.addEventListener("focusin", event => {
    if (open() && event.target !== opener && !panel.contains(event.target as Node)) dismiss();
  });
  let revision = 0;
  const sync = async () => {
    const current = ++revision;
    const maximized = await app.isMaximized();
    if (current !== revision) return;
    maximize.classList.toggle("is-maximized", maximized);
    const key = maximized ? "win.restore" : "win.maximize";
    maximize.dataset.i18nAria = key;
    maximize.dataset.i18nTitle = key;
    applyStatic(maximize.parentElement!);
  };
  return sync;
}

export async function wireWindow(): Promise<void> {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const app = getCurrentWindow();
  const sync = bindWindowControls(app);
  void sync();
  void app.onResized(() => void sync());
}
