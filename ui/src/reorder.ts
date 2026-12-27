// Pointer capture keeps a drop on top of a login button from clicking it.
// Deck, cards and list all reuse the same local order, regardless of sorting or filters.
export function bindReordering(container: HTMLElement, move: (from: string, to: string) => void) {
  type Drag = { origin: HTMLElement; id: number; x: number; y: number; active: boolean };
  let drag: Drag | undefined;
  let destination: HTMLElement | null = null;
  let scrollFrame = 0;
  let suppressClick = false;
  const clearTarget = () => {
    destination?.classList.remove("drop-before", "drop-after");
    destination = null;
  };
  const cancel = () => {
    cancelAnimationFrame(scrollFrame);
    clearTarget();
    if (!drag) return;
    if (drag.active) {
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
    }
    drag.origin.classList.remove("moving");
    container.classList.remove("ordering");
    if (container.hasPointerCapture(drag.id)) container.releasePointerCapture(drag.id);
    drag = undefined;
  };
  function locate(x: number, y: number) {
    cancelAnimationFrame(scrollFrame);
    if (!drag?.active || !drag.origin.isConnected) return cancel();
    clearTarget();
    const card = document.elementFromPoint(x, y)?.closest<HTMLElement>(".account");
    if (card && container.contains(card) && card !== drag.origin) {
      destination = card;
      const after = drag.origin.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING;
      card.classList.add(after ? "drop-after" : "drop-before");
    }
    const rect = container.getBoundingClientRect();
    const wide = document.documentElement.classList.contains("isWide");
    const start = wide ? x - rect.left : y - rect.top;
    const end = wide ? rect.right - x : rect.bottom - y;
    const delta = start < 23 ? -7 : end < 23 ? 7 : 0;
    if (delta && start >= 0 && end >= 0 && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
      scrollFrame = requestAnimationFrame(() => {
        container.scrollBy(wide ? delta : 0, wide ? 0 : delta);
        locate(x, y);
      });
    }
  }
  container.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary || container.classList.contains("chronological")) return;
    const face = (event.target as Element).closest(".profile-face,.medal");
    const origin = face?.closest<HTMLElement>(".account");
    if (origin) drag = { origin, id:event.pointerId, x:event.clientX, y:event.clientY, active:false };
  });
  window.addEventListener("pointermove", event => {
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7) return;
      container.setPointerCapture(drag.id);
      drag.active = true;
      drag.origin.classList.add("moving");
      container.classList.add("ordering");
    }
    locate(event.clientX, event.clientY);
  });
  window.addEventListener("pointerup", event => {
    if (!drag || drag.id !== event.pointerId) return;
    if (drag.active) locate(event.clientX, event.clientY);
    const from = drag?.origin.dataset.key, to = destination?.dataset.key;
    cancel();
    if (from && to) move(from, to);
  });
  container.addEventListener("click", event => {
    if (suppressClick) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  window.addEventListener("keydown", event => {
    if (drag && event.key === "Escape") { cancel(); event.preventDefault(); event.stopPropagation(); }
  }, true);
  container.addEventListener("lostpointercapture", event => { if (drag?.id === event.pointerId && event.target === container) cancel(); });
  window.addEventListener("blur", cancel);
  window.addEventListener("pointercancel", cancel);
}
