import { api, type ActiveSession } from "./api";

// Observational only. The login path always obtains its own, fresh gameStatus.
export class SessionMonitor {
  private snapshot: ActiveSession | null = null;
  private revision = 0;
  private checking = false;
  private pending = false;
  private paused = true;
  private timer?: number;

  constructor(private readonly redraw: () => void) {}

  forProfile(id: string): "connected" | "playing" | null {
    if (!id || id !== this.snapshot?.preferenceId) return null;
    return this.snapshot.inGame ? "playing" : "connected";
  }

  private publish(value: ActiveSession | null) {
    if (value?.preferenceId === this.snapshot?.preferenceId && value?.inGame === this.snapshot?.inGame) return;
    this.snapshot = value;
    this.redraw();
  }

  private refresh = async () => {
    clearTimeout(this.timer);
    if (this.paused || document.hidden) return;
    if (this.checking) {
      this.pending = true;
      return;
    }
    const revision = this.revision;
    this.checking = true;
    try {
      const session = await api.activeSession().catch(() => null);
      if (revision === this.revision) this.publish(session?.preferenceId ? session : null);
    } finally {
      this.checking = false;
      const delay = this.pending ? 0 : 25_000;
      this.pending = false;
      if (!this.paused && !document.hidden) this.timer = window.setTimeout(this.refresh, delay);
    }
  };

  // WebView2 can emit focus and visibilitychange together when restored. One
  // short debounce keeps them from starting two consecutive process scans.
  private onFocus = () => {
    if (this.paused || document.hidden) return;
    clearTimeout(this.timer);
    if (this.checking) {
      this.pending = true;
      return;
    }
    this.timer = window.setTimeout(this.refresh, 80);
  };

  private onVisibilityChange = () => {
    this.revision++;
    this.pending = false;
    clearTimeout(this.timer);
    if (document.hidden) return;
    // Drop any previous confirmation before displaying the restored window.
    // While minimized, both this redraw and the local status scan are skipped.
    this.publish(null);
    this.onFocus();
  };

  // Invalidate any result obtained before the start of a switch or profile edit.
  invalidate() {
    this.revision++;
    clearTimeout(this.timer);
    this.publish(null);
    void this.refresh();
  }

  pause() {
    this.paused = true;
    this.invalidate();
  }

  resume() {
    this.paused = false;
    void this.refresh();
  }

  start() {
    window.addEventListener("focus", this.onFocus);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    this.resume();
  }
}
