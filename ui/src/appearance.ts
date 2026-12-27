import "./appearance.css";
import { esc } from "./dom";
import { lang, t } from "./i18n";

const presets = ["Main", "Duo", "Smurf", "Tryhard"];
const roles = ["none", "top", "jungle", "mid", "bot", "support"] as const;
export type Role = typeof roles[number];
const roleNames: Record<Role, string> = {
  none: "", top: "Top", jungle: "Jungle", mid: "Mid", bot: "Bot", support: "Support",
};

// Small, single-colour silhouettes for both the chooser and the account list.
const rolePaths: Record<Exclude<Role, "none">, string> = {
  top: "M3 3h4v3h3V3h4v3h3V3h4v7l-3 2 1 7h2v3h-7v-5a2 2 0 0 0-4 0v5H3v-3h2l1-7-3-2ZM8 9v2h8V9Z",
  jungle: "M12 22C12 14 9 10 5 7L4 2Q11 6 13 13Q14 5 20 1L18 10Q14 14 12 22ZM10 22Q2 18 2 8Q10 13 10 22ZM14 21Q16 14 22 10Q21 19 14 21Z",
  mid: "M21.8 2.2 20.5 9 11 16.3 13 19l-2 2-3.8-4L4 21l-2-2 4-3.3L2 12l2-2 2.8 2.1L15 3.5ZM8.7 13.7 10 15l8-9Z",
  bot: "M2 5Q17 5 19 21L15 17Q13 11 7 9ZM2 7l2 4v7h7l4 2H2ZM16 2h6v6l-2-2-8 8-1 3-5 1 1-5 3-1 8-8Z",
  support: "M12 2 16 8 12 13 8 8ZM1 5l5 2 5 8v7l-4-5v-3l-4-2 4-1-5-2ZM23 5l-5 2-5 8v7l4-5v-3l4-2-4-1 5-2Z",
};

export function roleName(role: Role): string {
  return roleNames[role];
}

export function roleIcon(role: Role): string {
  if (role === "none") return "";
  return `<svg class="la-role-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="${rolePaths[role]}"/></svg>`;
}

// Only opaque, local preference IDs index these records. Sorting accounts or
// refreshing a Riot profile must not reassign the user's scenery and colours.
interface Mark {
  slot: number;
  place: number;
  color: number;
  label: string;
  role: Role;
  photo?: string;
}

export interface Appearance {
  label: string;
  searchLabel: string;
  role: Role;
  color: number;
  place: number;
  accent: string;
  artwork: string;
  position: string;
  size: string;
  symbol: string;
  location: string;
}

const places = [
  ["Cascades de jade", "Jade Falls", 0],
  ["Port du couchant", "Sunset Harbour", 4],
  ["Cimes astrales", "Astral Peaks", 3],
  ["Temple des érables", "Maple Temple", 5],
  ["Îles célestes", "Sky Islands", 1],
  ["Fjord boréal", "Northern Fjord", 9],
  ["Chêne solaire", "Sunlit Oak", 6],
  ["Citadelle de braise", "Ember Citadel", 7],
  ["Palais des sables", "Sand Palace", 8],
  ["Jardin des lotus", "Lotus Garden", 10],
] as const;

const palette = [
  ["Turquoise", "Turquoise", "#4adfc9", "M12 2 22 12 12 22 2 12Z"],
  ["Azur", "Azure", "#6fb4ff", "M12 2 22 20H2Z"],
  ["Ardoise", "Slate", "#b7c5df", "M2 5h20v5H2zm0 9h20v5H2z"],
  ["Améthyste", "Amethyst", "#c09bff", "M3 2 12 9 21 2 18 19 12 22 6 19Z"],
  ["Abricot", "Apricot", "#ff9d67", "M13 1 3 14h7L8 23 22 8h-8l3-7Z"],
  ["Rose", "Pink", "#ff89b7", "M12 21 3 12C-3 5 6-1 12 6 18-1 27 5 21 12Z"],
  ["Citron", "Lime", "#d2e880", "M3 21C1 6 12 3 22 3c-1 8-3 18-15 17l10-12Z"],
  ["Corail", "Coral", "#ff807d", "M12 1C13 9 22 9 20 17Q18 23 12 22C1 21 2 11 8 8L9 14Q13 11 12 1"],
  ["Or", "Gold", "#f4ce69", "M12 1 15 9 23 9 17 14 19 22 12 17 5 22 7 14 1 9 9 9Z"],
  ["Ciel", "Sky", "#68d9ff", "M2 16q5-7 10-3t10-3v6q-5 7-10 3T2 22ZM2 6q5-7 10-3t10-3v6q-5 7-10 3T2 12Z"],
  ["Menthe", "Mint", "#84e8a4", "M12 1 22 7V17L12 23 2 17V7Z"],
  ["Neutre", "Neutral", "#adb6c2", "M12 2a10 10 0 1 0 .01 0Z"],
] as const;
const order = [0, 3, 4, 2, 8, 9, 1, 6, 7, 5];
const text = (fr: string, en: string) => lang() === "fr" ? fr : en;
const locationName = (index: number) => places[index][lang() === "fr" ? 0 : 1];
const colorName = (index: number) => palette[index][lang() === "fr" ? 0 : 1];
const storage = import.meta.env.DEV ? "haykes.v1.dev.appearance" : "haykes.v1.appearance";
const maxPhoto = 12 * 1024 * 1024;
const photoTypes = ["image/jpeg", "image/png", "image/webp"];
const marks = new Map<string, Mark>();
const photos = new Map<string, string>();
const loading = new Map<string, Promise<void>>();
const retryPhotoAt = new Map<string, number>();
const announce = () => window.dispatchEvent(new Event("la-appearance"));

function defaults(slot: number): Mark {
  const place = order[slot % order.length];
  const idx = slot % palette.length;
  const color = idx < order.length ? places[order[idx]][2] : idx === 10 ? 2 : 11;
  return { slot, place, color, label: "", role: "none" };
}

function labelFor(mark: Mark): string {
  const suffix = Math.floor(mark.slot / palette.length);
  return mark.label || colorName(mark.color) + (suffix ? " " + (suffix + 1) : "");
}

try {
  const items = JSON.parse(localStorage.getItem(storage) || "[]");
  if (Array.isArray(items)) {
    for (const pair of items) {
      if (!Array.isArray(pair)) continue;
      const [id, value] = pair;
      if (!id || typeof id !== "string" || !value ||
          !Number.isSafeInteger(value.slot) || value.slot < 0 ||
          !Number.isInteger(value.place) || !places[value.place] ||
          !Number.isInteger(value.color) || !palette[value.color] ||
          typeof value.label !== "string") continue;
      const { slot, place, color, label, photo } = value;
      marks.set(id, { slot, place, color, label: label.slice(0, 20),
        role: roles.includes(value.role) ? value.role : "none",
        photo: typeof photo === "string" && /^[a-z0-9-]{36}$/.test(photo) ? photo : undefined });
    }
  }
} catch {
  // A disabled or corrupt web store must not block startup.
}

function persist(): void {
  localStorage.setItem(storage, JSON.stringify(Array.from(marks)));
}

// The database keeps only image blobs, never a path, filename or account name.
// A new image gets a new ID, so a failed save can leave the prior one intact.
let database: Promise<IDBDatabase> | undefined;
function openDatabase(): Promise<IDBDatabase> {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open(storage, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore("images");
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result;
        db.onversionchange = () => { db.close(); database = undefined; };
        resolve(db);
      };
    });
    database.catch(() => { database = undefined; });
  }
  return database;
}

async function photoRecord(key: string, write?: Blob | null): Promise<Blob | undefined> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("images", write === undefined ? "readonly" : "readwrite");
    const store = tx.objectStore("images");
    const request = write === undefined ? store.get(key) :
      write === null ? store.delete(key) : store.put(write, key);
    tx.onabort = () => reject(tx.error);
    tx.oncomplete = () => resolve(request.result instanceof Blob ? request.result : undefined);
  });
}

function removePhoto(key: string): void {
  const url = photos.get(key);
  photos.delete(key);
  retryPhotoAt.delete(key);
  if (url) URL.revokeObjectURL(url);
  void photoRecord(key, null).catch(() => undefined);
}

function loadPhoto(id: string, key: string): Promise<void> {
  if (photos.has(key) || (retryPhotoAt.get(key) ?? 0) > Date.now()) return Promise.resolve();
  const task = loading.get(key);
  if (task) return task;
  const promise = photoRecord(key).then(blob => {
    if (marks.get(id)?.photo !== key) return;
    if (!blob || !photoTypes.includes(blob.type) || blob.size > maxPhoto) {
      retryPhotoAt.set(key, Date.now() + 60_000);
      return;
    }
    retryPhotoAt.delete(key);
    photos.set(key, URL.createObjectURL(blob));
    window.dispatchEvent(new Event("la-photo-loaded"));
  }).catch(() => {
    if (marks.get(id)?.photo === key) retryPhotoAt.set(key, Date.now() + 60_000);
  }).finally(() => loading.delete(key));
  loading.set(key, promise);
  return promise;
}

export function initAppearances(ids: string[]): void {
  const used = new Set(Array.from(marks.values(), value => value.slot));
  let next = 0;
  let changed = false;
  for (const id of ids) {
    if (!id) continue;
    if (!marks.has(id)) {
      while (used.has(next)) next++;
      marks.set(id, defaults(next++));
      changed = true;
    }
    const key = marks.get(id)?.photo;
    if (key && !document.hidden && !photos.has(key)) void loadPhoto(id, key);
  }
  if (changed) {
    try { persist(); } catch { /* Assignments remain stable for the current session. */ }
  }
}

export function forgetAppearance(id: string): void {
  const key = marks.get(id)?.photo;
  if (!marks.delete(id)) return;
  if (key) removePhoto(key);
  try { persist(); } catch { /* Deleting an account must still complete. */ }
}

function art(place: number, url?: string): Pick<Appearance, "artwork" | "position" | "size" | "location"> {
  if (url) {
    return { artwork: 'url(' + url + ')', position: "center", size: "cover",
      location: text("Mon paysage", "My background") };
  }
  const first = place < 4;
  const index = first ? place : place - 4;
  const columns = first ? 2 : 3;
  return {
    artwork: first ? 'url(/scenes/paysages.png)' : 'url(/scenes/horizons.png)',
    position: (index % columns) * (100 / (columns - 1)) + "% " + (index < columns ? "0%" : "100%"),
    size: first ? "201% 201%" : "302% 202%",
    location: locationName(place),
  };
}

export function getAppearance(id: string): Appearance {
  const mark = marks.get(id) ?? defaults(0);
  const { color, place } = mark;
  return { ...art(place, mark.photo ? photos.get(mark.photo) : undefined),
    // Implicit colour names belong to the editor and search, never the displayed identity.
    label: mark.label, searchLabel: labelFor(mark), role: mark.role, color, place, accent: palette[color][2], symbol: palette[color][3] };
}

function symbol(color: number): string {
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + palette[color][3] + '"/></svg>';
}

function backdrop(node: HTMLElement, place: number, image?: string): void {
  const scene = art(place, image);
  node.classList.toggle("la-personal", Boolean(image));
  node.style.backgroundImage = scene.artwork;
  node.style.backgroundPosition = scene.position;
  node.style.backgroundSize = scene.size;
}

// The editor works on a draft. Only an explicit save updates the account.
export function openAppearance(id: string, name: string, avatar: string): void {
  if (!id || document.getElementById("la-appearance")) return;
  if (!marks.has(id)) initAppearances([id]);
  const original = marks.get(id)!;
  const draft: Mark = { ...original };
  const dialog = document.createElement("dialog");
  dialog.id = "la-appearance";
  dialog.setAttribute("aria-labelledby", "la-appearance-title");
  const source = /^data:image\/(?:jpeg|png|webp)[,;]/.test(avatar) ? avatar : "";
  const portrait = source ? '<img class="la-avatar" src="' + esc(source) + '" alt="">' :
    '<span class="la-avatar" aria-hidden="true">' + esc(Array.from(name.split("#")[0].trim()).slice(0, 2).join("").toUpperCase() || "LA") + '</span>';
  const tiles = places.map((_, n) =>
    '<button type="button" class="la-scene" data-place="' + n + '" title="' + locationName(n) +
    '" aria-label="' + locationName(n) + '"></button>').join("");
  const swatches = palette.map(([, , shade], n) =>
    '<button type="button" data-paint="' + n + '" style="--la-shade:' + shade + '" aria-label="' +
    colorName(n) + '" title="' + colorName(n) + '">' + symbol(n) + '</button>').join("");
  const suggestions = presets.map(label =>
    `<button type="button" data-preset="${label}">${label}</button>`).join("");
  const noRole = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11h16v2H4z"/></svg>';
  const lanes = roles.map(role =>
    `<button type="button" data-role="${role}">${roleIcon(role) || noRole}${roleName(role) || text("Aucun", "None")}</button>`).join("");
  dialog.innerHTML = `
    <div class="la-vista" aria-hidden="true"><div class="la-frame"></div></div>
    <div class="la-location" aria-hidden="true"></div>
    <form class="la-sheet">
      <div class="la-heading">
        <h2 id="la-appearance-title">${text("Personnaliser", "Personalize")}</h2>
        <button type="button" class="la-x" aria-label="${esc(t("common.close"))}">×</button>
      </div>
      <div class="la-identity">
        <div class="la-preview">
          <div class="la-frame"></div>${portrait}
          <div class="la-caption"><strong>${esc(name)}</strong><span class="la-tag"></span></div>
        </div>
        <div class="la-labels">
          <label class="la-field">${text("Libellé personnel", "Personal label")}
            <input autocomplete="off" name="alias" maxlength="20" value="${esc(draft.label)}">
          </label>
          <div class="la-presets" role="group" aria-label="${text("Libellés suggérés", "Suggested labels")}">${suggestions}</div>
        </div>
        <fieldset>
          <legend><span class="la-legend">${text("Rôle préféré", "Preferred role")}</span></legend>
          <div class="la-roles">${lanes}</div>
        </fieldset>
      </div>
      <div class="la-decor">
        <fieldset>
          <legend><span class="la-legend">
            <span>${text("Paysage", "Scenery")} <span class="la-scene-name"></span></span>
            <button type="button" class="la-link la-upload">${text("Mon image…", "My image…")}</button>
          </span></legend>
          <input hidden type="file" class="la-photo-input" accept="image/png,image/jpeg,image/webp">
          <div class="la-scenes">${tiles}</div>
          <div class="la-note">${text("PNG, JPEG ou WebP · 12 Mio max. L’image reste sur ce PC.", "PNG, JPEG or WebP · 12 MiB max. Stored on this PC only.")}</div>
        </fieldset>
        <fieldset>
          <legend><span class="la-legend">
            <span>${text("Couleur et symbole", "Color and symbol")}</span>
            <button type="button" class="la-link la-match">${text("Assortir au décor", "Match scenery")}</button>
          </span></legend>
          <div class="la-swatches">${swatches}</div>
        </fieldset>
      </div>
      <div role="alert" class="la-issue"></div>
      <div class="la-actions">
        <button type="button" class="la-link la-cancel">${esc(t("common.cancel"))}</button>
        <button type="submit" class="la-save">${esc(t("common.save"))}</button>
      </div>
    </form>`;

  document.body.append(dialog);
  const el = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const all = (selector: string) => [...dialog.querySelectorAll<HTMLButtonElement>(selector)];
  const form = el<HTMLFormElement>("form");
  const field = el<HTMLInputElement>("[name=alias]");
  const input = el<HTMLInputElement>(".la-photo-input");
  const issue = el(".la-issue");
  const match = el<HTMLButtonElement>(".la-match");
  const save = el<HTMLButtonElement>(".la-save");
  const scenes = all("[data-place]");
  const colors = all("[data-paint]");
  const choices = all("[data-role]");
  const shortcuts = all("[data-preset]");
  let pendingPhoto: Blob | undefined;
  let previewUrl = "";
  let sequence = 0;
  let saving = false;

  function discard(): void {
    sequence++;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    pendingPhoto = undefined;
    previewUrl = "";
    save.disabled = false;
  }
  function preview(): void {
    draft.label = field.value.trim();
    const custom = previewUrl || (draft.photo && photos.get(draft.photo));
    const label = art(draft.place, custom).location;
    field.placeholder = labelFor({ ...draft, label: "" });
    const role = draft.role === "none" ? "" :
      `<span class="la-current-role">${roleIcon(draft.role)}${roleName(draft.role)}</span>`;
    el(".la-tag").innerHTML = symbol(draft.color) + '<span>' + esc(labelFor(draft)) + '</span>' + role;
    el(".la-preview").style.setProperty("--la-shade", palette[draft.color][2]);
    el(".la-scene-name").textContent = label;
    el(".la-location").textContent = label;
    for (const layer of dialog.querySelectorAll<HTMLElement>(".la-frame")) {
      backdrop(layer, draft.place, custom);
    }
    scenes.forEach((b, n) => b.setAttribute("aria-pressed", String(!custom && n === draft.place)));
    colors.forEach((b, n) => b.setAttribute("aria-pressed", String(n === draft.color)));
    shortcuts.forEach((b, n) => b.setAttribute("aria-pressed", String(presets[n] === draft.label)));
    choices.forEach((b, n) => {
      const selected = roles[n] === draft.role;
      b.setAttribute("aria-pressed", String(selected));
      b.tabIndex = selected ? 0 : -1;
    });
    match.hidden = !!custom;
    match.disabled = places[draft.place][2] === draft.color;
  }

  scenes.forEach((button, n) => {
    backdrop(button, n);
    button.onclick = () => {
      discard();
      draft.photo = undefined;
      draft.place = n;
      issue.textContent = "";
      preview();
    };
  });
  colors.forEach((button, n) => {
    button.onclick = () => { draft.color = n; preview(); };
  });
  choices.forEach((button, n) => {
    button.onclick = () => { draft.role = roles[n]; preview(); };
  });
  shortcuts.forEach((button, n) => {
    button.onclick = () => {
      field.value = draft.label === presets[n] ? "" : presets[n];
      preview();
    };
  });
  field.oninput = preview;
  match.onclick = () => { draft.color = places[draft.place][2]; preview(); };
  el(".la-upload").onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (!photoTypes.includes(file.type) || file.size > maxPhoto) {
      issue.textContent = text("Choisis un PNG, JPEG ou WebP de 12 Mio maximum.", "Choose a PNG, JPEG or WebP up to 12 MiB.");
      return;
    }
    const token = ++sequence;
    save.disabled = true;
    try {
      const fileBlob = file.slice(0, file.size, file.type);
      const bitmap = await createImageBitmap(fileBlob);
      const pixels = bitmap.width * bitmap.height;
      bitmap.close();
      if (sequence !== token) return;
      if (pixels > 36_000_000) {
        issue.textContent = text("Choisis une image de 36 mégapixels maximum.", "Choose an image up to 36 megapixels.");
        return;
      }
      const url = URL.createObjectURL(fileBlob);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      pendingPhoto = fileBlob;
      previewUrl = url;
      issue.textContent = "";
      preview();
    } catch {
      if (token === sequence) issue.textContent = text("Image illisible. Essaie un autre fichier.", "Cannot read this image. Try another file.");
    } finally {
      if (token === sequence) save.disabled = false;
    }
  };

  dialog.onkeydown = event => {
    event.stopPropagation();
    if (event.key === "F5" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "r")) event.preventDefault();
    const button = event.target as HTMLButtonElement;
    const group = [scenes, colors, choices].find(buttons => buttons.includes(button));
    if (!group || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
    const amount = vertical ? Math.max(1, group.findIndex(b => b.offsetTop !== group[0].offsetTop)) : 1;
    const step = ["ArrowLeft", "ArrowUp"].includes(event.key) ? -amount : amount;
    const next = group[(group.indexOf(button) + step + group.length) % group.length];
    next.focus();
    next.click();
  };
  const cancel = () => { if (!saving) dialog.close(); };
  el(".la-x").onclick = cancel;
  el(".la-cancel").onclick = cancel;
  dialog.onclick = event => {
    event.stopPropagation();
    if (event.target === dialog) cancel();
  };
  dialog.oncancel = event => { if (saving) event.preventDefault(); };
  const workspace = document.getElementById("workspace")!;
  const previous = document.activeElement as HTMLElement | null;
  const escape = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      cancel();
    }
  };
  dialog.onclose = () => {
    document.removeEventListener("keydown",escape,true);
    workspace.inert = false;
    discard();
    dialog.remove();
    previous?.focus({preventScroll:true});
  };

  form.onsubmit = async event => {
    event.preventDefault();
    if (saving || save.disabled) return;
    saving = true;
    form.inert = true;
    const next = { ...draft };
    let written: string | undefined;
    try {
      if (pendingPhoto) {
        const key = crypto.randomUUID();
        await photoRecord(key, pendingPhoto);
        next.photo = written = key;
      }
      if (marks.get(id) !== original) throw new Error("Account changed");
      marks.set(id, next);
      try { persist(); } catch (error) { marks.set(id, original); throw error; }
    } catch {
      if (written) removePhoto(written);
      issue.textContent = text("Sauvegarde locale impossible. Vérifie l’espace disponible.", "Cannot save locally. Check available storage.");
      saving = false;
      form.inert = false;
      save.focus();
      return;
    }
    if (written) {
      photos.set(written, previewUrl);
      previewUrl = "";
    }
    if (original.photo && original.photo !== next.photo) removePhoto(original.photo);
    dialog.close();
    announce();
  };

  preview();
  // Only the content is blocked by the editor. Leave the Windows frame usable.
  workspace.inert = true;
  document.addEventListener("keydown",escape,true);
  dialog.show();
  field.focus({ preventScroll: true });
  field.select();
  if (draft.photo && !photos.has(draft.photo)) {
    void loadPhoto(id, draft.photo).then(() => { if (dialog.open) preview(); });
  }
}
