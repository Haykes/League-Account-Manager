// Deliberately separate from native account data and the browser preview.
const storageKey = import.meta.env.DEV ? "haykes.v1.dev.display" : "haykes.v1.display";
export const displayOptions = ["big", "contrast", "still", "animateLogin", "plain"] as const;

function applyDisplay(active: readonly string[]): void {
  for (const option of displayOptions) {
    document.documentElement.classList.toggle(option, active.includes(option));
  }
}

// Load before the startup animation and before rendering the first account.
try {
  const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
  if (Array.isArray(saved)) applyDisplay(saved);
} catch {
  // Storage disabled or corrupt. The interface remains usable.
}

export function saveDisplay(checked: (name: string) => boolean): boolean {
  const active = displayOptions.filter(checked);
  applyDisplay(active);
  try {
    localStorage.setItem(storageKey, JSON.stringify(active));
    return true;
  } catch {
    // Applying a choice in memory still helps for the current session.
    return false;
  }
}

export function minimizeMotion(): boolean {
  return document.documentElement.classList.contains("still") ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
