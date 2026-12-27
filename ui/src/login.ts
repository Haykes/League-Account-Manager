// Full-screen sign-in progress: shows each step reported by the backend
// ("login-step" events) as it happens.

import { accountLabel, type AccountView, type LoginStep, type LoginUpdate } from "./api";
import { $, esc, fragment } from "./dom";
import { lang, t, type MessageKey } from "./i18n";
import { art } from "./portraits";
import { loginFrame, loginIcon } from "./login-art";

export interface LoginAppearance {
  avatar: string;
  initials: string;
  label: string;
  accent: string;
  artwork: string;
  position: string;
  size: string;
  plain: boolean;
}

type StepState = "pending" | "active" | "done" | "error";

const LABELS: Record<LoginStep, MessageKey> = {
  closeLeague: "login.step.closeLeague",
  openClient: "login.step.openClient",
  signOut: "login.step.signOut",
  signIn: "login.step.signIn",
  verification: "login.step.verification",
  focus: "login.step.focus",
  type: "login.step.type",
  launchGame: "login.step.launchGame",
  updating: "login.step.updating",
  done: "login.step.done",
};

export interface LoginOverlay {
  step(step: LoginStep): void;
  update(progress: LoginUpdate | null): void;
  succeed(title: string): void;
  finishInClient(): void;
  fail(message: string, title?: string): void;
  close(): void;
}

/** Minutes and seconds (or hours), matching the client's compact style. */
function formatRemaining(ms: number): string {
  const total = Math.max(1, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${minutes}:${ss}`;
}

export function openLoginOverlay(options: {
  account: AccountView;
  appearance: LoginAppearance;
  viaRiot: boolean;
  closeLeague: boolean;
  launchGame: boolean;
  preview?: boolean;
  onCancel: () => void;
}): LoginOverlay {
  const {appearance} = options;
  const name = accountLabel(options.account);
  const region = options.account.regionDisplay || options.account.region;
  const initials = appearance?.initials || Array.from(name).slice(0, 2).join("").toUpperCase();
  const escapeKey = lang() === "fr" ? "Échap" : "Esc";
  // Starting the client and waiting for its session are one action, and so
  // are finding the form, typing and confirming: four separate rows only
  // repeated what the title already said.
  const steps: LoginStep[] = options.viaRiot
    ? [
        ...(options.closeLeague ? (["closeLeague"] as LoginStep[]) : []),
        "openClient",
        "signOut",
        "signIn",
        ...(options.launchGame ? (["launchGame"] as LoginStep[]) : []),
      ]
    : ["focus", "type"];
  const states = new Map<LoginStep, StepState>(steps.map((step) => [step, "pending"]));
  const previousFocus = document.activeElement;
  let closed = false;
  let settled = false;
  // A patch replaces the launch label; it is not a separate row.
  let updating = false;
  const label = (step: LoginStep) => {
    if (step === "launchGame" && updating) return t("login.step.updating");
    return step === "focus" && !options.viaRiot ? t("login.step.focusPrevious") : t(LABELS[step]);
  };

  const overlay = fragment(`
    <div class="login-overlay${options.preview ? " is-preview" : ""}" role="dialog" aria-modal="true" aria-label="${esc(name)}" tabindex="-1">
      <div class="login-landscape" aria-hidden="true"><div></div></div>
      <div class="login-stage">
        <div class="login-identity">
          <div class="login-orbit" aria-hidden="true">
            ${loginFrame()}
            <span class="login-wave"></span>
            <div class="login-portrait">${esc(initials)}</div>
            <div class="login-emblem" hidden></div>
          </div>
          ${options.preview ? `<p class="preview-notice">${lang() === "fr" ? "Aperçu · Aucune connexion réelle" : "Preview · No actual sign-in"}</p>` : ""}
          <h2 class="login-title" aria-live="polite">${esc(t("login.title"))}</h2>
          <p class="login-account">
            ${appearance?.label ? `<span class="login-label">${esc(appearance.label)}</span>` : ""}
            <span class="login-name">${esc(name)}${region ? ` · ${esc(region)}` : ""}</span>
          </p>
        </div>
        <div class="login-details">
        <div class="login-progress" role="progressbar" aria-live="polite" aria-label="${esc(t("login.title"))}" aria-valuemin="0" aria-valuemax="${steps.length}" aria-valuenow="0"></div>
        <ol class="login-steps">
          ${steps
            .map(
              (step, index) => `<li data-step="${step}" class="pending">
                ${index ? '<span class="login-wire" aria-hidden="true"></span>' : ""}
                <span class="step-icon" aria-hidden="true">${loginIcon(step)}</span>
                <span class="step-label">${esc(label(step))}</span>
              </li>`,
            )
            .join("")}
        </ol>
        <div class="login-update" hidden>
          <span class="login-update-percent"></span>
          <span class="login-update-eta" hidden></span>
          <span class="login-update-track" aria-hidden="true"><span class="login-update-fill"></span></span>
        </div>
        <p class="login-message" role="status" hidden></p>
        <div class="login-actions">
          <button class="btn btn-ghost" data-login="cancel" aria-keyshortcuts="Escape">${esc(t(options.preview ? "common.close" : "common.cancel"))}<kbd>${escapeKey}</kbd></button>
          <button class="btn btn-primary" data-login="close" aria-keyshortcuts="Escape" hidden>${esc(t("common.close"))}<kbd>${escapeKey}</kbd></button>
        </div>
        </div>
      </div>
    </div>`);
  if (appearance) {
    if (CSS.supports("color", appearance.accent)) overlay.style.setProperty("--beam", appearance.accent);
    if (!appearance.plain) {
      const art = $(".login-landscape > div", overlay);
      art.style.backgroundImage = appearance.artwork;
      art.style.backgroundPosition = appearance.position;
      art.style.backgroundSize = appearance.size;
      if (appearance.size === "cover") art.classList.add("personal");
    }
  }
  // A fast click can open this overlay before OP.GG has returned the portrait.
  const portrait = $(".login-portrait", overlay);
  let requested = "";
  const updatePortrait = (src: string) => {
    if (!src || requested === src) return;
    requested = src;
    if (portrait.querySelector("img")?.getAttribute("src") === src) return;
    const avatar = new Image();
    avatar.alt = "";
    // Keep initials or the previous icon visible until its replacement is decoded.
    // A slow response must not overwrite a newer icon.
    avatar.decoding = "async";
    avatar.src = src;
    void avatar.decode().then(() => {
      if (!closed && requested === src) portrait.replaceChildren(avatar);
    }, () => {
      if (requested === src) requested = "";
    });
  };
  const onProfile = (event:Event) => {
    const a = (event as CustomEvent<AccountView>).detail;
    if (a.region===options.account.region && a.name===options.account.name) updatePortrait(art(a));
  };
  updatePortrait(appearance.avatar);
  window.addEventListener("la-profile", onProfile);
  overlay.classList.toggle("login-animated", document.documentElement.classList.contains("animateLogin"));
  $("#modal-root").append(overlay);
  const progress = $(".login-progress", overlay);
  const line = $(".login-update", overlay);
  const percentLabel = $(".login-update-percent", line);
  const fill = $(".login-update-fill", line);
  const eta = $(".login-update-eta", line);
  const message = $(".login-message", overlay);
  const cancel = $<HTMLButtonElement>('[data-login="cancel"]', overlay);
  const close = $<HTMLButtonElement>('[data-login="close"]', overlay);
  const rows = steps.map(step => {
    const item = $(`[data-step="${step}"]`, overlay);
    return { step, item, caption: $(".step-label", item), icon: $(".step-icon", item) };
  });
  // Retrigger the single ripple only for a new phase, keeping all orbits continuous.
  const pulse = (phase: string) => {
    if (overlay.dataset.phase === phase) return;
    overlay.dataset.phase = phase;
    const wave = $(".login-wave", overlay);
    wave.replaceWith(wave.cloneNode(false));
  };

  const render = () => {
    let done = 0;
    let active: LoginStep | undefined;
    for (const { step, item, caption, icon } of rows) {
      const state = states.get(step) ?? "pending";
      if (state === "done") done++;
      if (state === "active") active = step;
      // The launch row is renamed while the game is patching.
      const text = label(step);
      if (caption.textContent === text && item.className === state) continue;
      if (caption.textContent !== text) caption.textContent = text;
      item.className = state;
      if (state === "active") item.setAttribute("aria-current", "step");
      else item.removeAttribute("aria-current");
      const symbol = step === "launchGame" && updating ? "updating" : step;
      icon.innerHTML = loginIcon(state === "done" ? "check" : state === "error" ? "error" : symbol);
    }
    if (active) pulse(updating ? "updating" : active);
    const description = active ? label(active) : t(done === steps.length ? "login.step.done" : "login.title");
    if (progress.ariaValueNow !== String(done)) progress.ariaValueNow = String(done);
    if (progress.ariaValueText !== description) progress.ariaValueText = description;
  };

  // The result stays on screen until the user closes it.
  const finish = (kind: "success" | "info" | "error", detail: string) => {
    settled = true;
    line.hidden = true;
    const seal = $(".login-emblem", overlay);
    seal.innerHTML = loginIcon(kind === "success" ? "check" : kind);
    seal.hidden = false;
    overlay.classList.add(`is-${kind}`);
    if (kind === "success") pulse(kind);
    const resultTitle = $(".login-title", overlay).textContent ?? "";
    progress.setAttribute("aria-label", resultTitle);
    progress.setAttribute("aria-valuetext", resultTitle);
    message.textContent = detail;
    message.hidden = !detail;
    cancel.hidden = true;
    close.hidden = false;
    close.focus();
  };

  const timers: number[] = [];
  const api: LoginOverlay = {
    step(step) {
      if (closed || settled) return;
      message.hidden = step !== "verification";
      if (step === "verification") {
        pulse(step);
        message.textContent = t("login.step.verification");
        progress.setAttribute("aria-valuetext", message.textContent);
        return;
      }
      if (step === "updating") {
        // A patch belongs to the launch row: keep it active and say what is
        // happening instead of adding a row that is usually skipped.
        if (!states.has("launchGame")) return;
        updating = true;
        const index = steps.indexOf("launchGame");
        steps.forEach((candidate, position) => {
          const state = states.get(candidate);
          if (position < index && state !== "error") states.set(candidate, "done");
        });
        states.set("launchGame", "active");
        render();
        return;
      }
      if (step === "launchGame" || step === "done") {
        updating = false;
        line.hidden = true;
      }
      if (step === "done") {
        steps.forEach((candidate) => {
          if (states.get(candidate) !== "error") states.set(candidate, "done");
        });
        render();
        return;
      }
      if (!states.has(step)) return;
      const index = steps.indexOf(step);
      steps.forEach((candidate, position) => {
        const state = states.get(candidate);
        // Steps passed over (such as signing out when nobody was signed in) count as done.
        if (position < index && state !== "error") states.set(candidate, "done");
        if (position > index) states.set(candidate, "pending");
      });
      states.set(step, "active");
      render();
    },
    update(update) {
      if (closed || settled || !updating) return;
      if (!update || update.percent === null || !Number.isFinite(update.percent)) {
        line.hidden = true;
        progress.ariaValueText = t("login.step.updating");
        return;
      }
      const percent = Math.round(Math.min(100, Math.max(0, update.percent)));
      const text = t("login.update.percent", { percent });
      if (line.hidden || percentLabel.textContent !== text) {
        percentLabel.textContent = text;
        fill.style.transform = `scaleX(${percent / 100})`;
        progress.ariaValueText = text;
      }
      const remaining = update.remainingMs ?? 0;
      eta.hidden = remaining <= 0;
      if (remaining > 0) {
        const time = t("login.update.remaining", { time: formatRemaining(remaining) });
        if (eta.textContent !== time) eta.textContent = time;
      }
      line.hidden = false;
    },
    // The account is already named under the title and the checked rows say
    // what was done, so a success needs no extra message.
    succeed(title) {
      if (closed || settled) return;
      api.step("done");
      $(".login-title", overlay).textContent = title;
      finish("success", "");
    },
    finishInClient() {
      if (closed || settled) return;
      updating = false;
      steps.forEach((step) => {
        if (states.get(step) === "active" && step !== "signIn") states.set(step, "done");
      });
      render();
      $(".login-title", overlay).textContent = t("login.finishTitle");
      finish("info", t("toast.finishSignIn"));
    },
    fail(message, title = t("login.failed")) {
      if (closed || settled) return;
      updating = false;
      steps.forEach((step) => {
        if (states.get(step) === "active") states.set(step, "error");
      });
      render();
      $(".login-title", overlay).textContent = title;
      finish("error", message);
    },
    close() {
      if (closed) return;
      closed = true;
      timers.forEach(timer => clearTimeout(timer));
      window.removeEventListener("la-profile", onProfile);
      document.removeEventListener("keydown", onKey, true);
      overlay.classList.add("login-out");
      const remove = () => {
        const returnFocus = overlay.contains(document.activeElement);
        overlay.remove();
        if (!returnFocus) return;
        const target = previousFocus instanceof HTMLElement && previousFocus.isConnected &&
          previousFocus !== document.body && !previousFocus.closest(".menu")
          ? previousFocus : document.querySelector<HTMLElement>("#accounts .selected");
        target?.focus({ preventScroll: true });
      };
      // Respect the sign-in motion preference, including its Windows override.
      // Child checkmarks and ripples must never cut the dialog's own fade short.
      const fade = overlay.getAnimations().find(a => a instanceof CSSAnimation && a.animationName === "fade-out");
      if (fade && !document.hidden) void fade.finished.then(remove, remove);
      else remove();
    },
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      const button = overlay.querySelector<HTMLButtonElement>("button:not([hidden]):not(:disabled)");
      (button ?? overlay).focus();
      return;
    }
    if (event.key !== "Escape") return;
    event.stopPropagation();
    if (close.hidden) cancel.click();
    else api.close();
  };
  document.addEventListener("keydown", onKey, true);
  cancel.addEventListener("click", () => {
    // Disabling a focused control drops focus onto the underlying page. Keep
    // keyboard input in the dialog while cancellation is being acknowledged.
    if (document.activeElement === cancel) overlay.focus({ preventScroll: true });
    cancel.disabled = true;
    options.onCancel();
  });
  close.addEventListener("click", () => api.close());
  cancel.focus();
  render();
  if (options.preview) {
    api.step("openClient");
    timers.push(
      window.setTimeout(() => api.step("signOut"), 1200),
      window.setTimeout(() => api.step("signIn"), 2600),
      window.setTimeout(() => api.step("launchGame"), 6000),
      window.setTimeout(() => api.succeed(lang() === "fr" ? "Fin de l’aperçu" : "End of preview"), 7500),
    );
  }
  return api;
}
