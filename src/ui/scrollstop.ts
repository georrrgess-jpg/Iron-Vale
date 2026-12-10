/**
 * Hard stops for scrolling menus. CSS `overscroll-behavior: none` covers modern browsers; this guard covers iOS
 * WebViews that still rubber-band: a drag that would scroll past the top or bottom of the nearest scrollable
 * ancestor is cancelled, and a drag with nothing to scroll is cancelled too. Horizontal scrollers are left alone.
 */
function scroller(el: EventTarget | null): HTMLElement | null {
  let n = el instanceof HTMLElement ? el : null;
  while (n && n !== document.body) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight + 1) return n;
    n = n.parentElement;
  }
  return null;
}

export function installScrollStop(): void {
  let y0 = 0;
  let x0 = 0;
  let host: HTMLElement | null = null;
  document.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    y0 = t.clientY; x0 = t.clientX;
    host = scroller(e.target);
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 1 || !e.cancelable) return;
    const t = e.touches[0];
    const dy = t.clientY - y0;
    if (Math.abs(t.clientX - x0) > Math.abs(dy)) return; // horizontal gesture: scroll-x rows and swipes
    // Combat owns its own gestures (drag-and-drop, timing taps).
    if ((e.target as HTMLElement | null)?.closest?.('.combat-screen, [data-gesture]')) return;
    if (!host) { e.preventDefault(); return; }
    const atTop = host.scrollTop <= 0;
    const atBottom = host.scrollTop + host.clientHeight >= host.scrollHeight - 1;
    if ((dy > 0 && atTop) || (dy < 0 && atBottom)) e.preventDefault();
  }, { passive: false });
}
