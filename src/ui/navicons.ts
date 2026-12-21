/**
 * Bottom-navigation icon set (Frostforge): one 24 px grid, crisp 1.6 strokes. Shapes carry a role class and the bar's
 * CSS (src/ui/css/navbar.css) paints them: idle = cool outline with a faint glacier wash; active = filled with the frosted
 * steel gradient, a midnight line, glacier-cyan accents, one ember spark and a small lit bevel.
 *   .f  main body (fill + line)     .d  detail line     .t  cyan accent     .e  ember spark     .k  dark cut-out
 *   .h  lit bevel (active only)
 * Ids are prefixed `nv-`; the bar is built once so gradient ids never collide.
 */
const defs = `
<linearGradient id="nv-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".42" stop-color="#cfe6f7"/><stop offset="1" stop-color="#7d9fc0"/></linearGradient>
<linearGradient id="nv-teal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b6f0ff"/><stop offset=".55" stop-color="#1fb4e8"/><stop offset="1" stop-color="#0f6d9c"/></linearGradient>
<linearGradient id="nv-ember" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd2b3"/><stop offset=".5" stop-color="#ff8a4c"/><stop offset="1" stop-color="#c4541f"/></linearGradient>`;

/** Shared <defs> block, injected once into the bar. */
export const NAV_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>${defs}</defs></svg>`;

const S = (body: string) => `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${body}</svg>`;

export const NAV_ICONS = {
  /** Home: a keep with merlons, an arched gate, slit windows and an ember pennant. */
  home: S(`
    <path class="f" d="M3.6 21V9.4L6 7.8V5.2h2.6v1L12 3.6l3.4 2.6v-1H18v2.6l2.4 1.6V21z"/>
    <path class="k" d="M9.6 21v-3.6a2.4 2.4 0 0 1 4.8 0V21z"/>
    <path class="d k" d="M6.6 12v2.2M17.4 12v2.2"/>
    <path class="e" d="M12 3.6V1.2l3 1.1-3 1.1"/>
    <path class="h" d="M5 10.2 12 5"/>`),
  /** Campaign: a folded map, a dashed route and an ember waypoint flag. */
  campaign: S(`
    <path class="f" d="M2.8 6.4 8.2 4.4l7.6 2 5.4-2v13.2l-5.4 2-7.6-2-5.4 2z"/>
    <path class="d" d="M8.2 4.4v13.2M15.8 6.4v13.2"/>
    <path class="d" stroke-dasharray="1.6 2" d="M4.8 15.8c1.6-.8 2.4-2.8 4.4-2.8s2.4 1 3.6.4"/>
    <path class="t" d="M17.4 14.6c-1.9-1.9-3-3.2-3-4.7a3 3 0 0 1 6 0c0 1.5-1.1 2.8-3 4.7z"/>
    <circle class="k" cx="17.4" cy="9.9" r="1"/>
    <path class="h" d="M3.8 7.4 7.4 6"/>`),
  /** Armory: two crossed blades over a small kite shield. */
  armory: S(`
    <g transform="rotate(38 12 12)">
      <path class="f" d="M12 1.6l1.3 2v10.8h-2.6V3.6z"/>
      <path class="f" d="M8.6 14.4h6.8v1.8H8.6z"/>
      <path class="d" d="M12 16.2v2.6"/><circle class="e" cx="12" cy="20" r="1"/>
    </g>
    <g transform="rotate(-38 12 12)">
      <path class="f" d="M12 1.6l1.3 2v10.8h-2.6V3.6z"/>
      <path class="f" d="M8.6 14.4h6.8v1.8H8.6z"/>
      <path class="d" d="M12 16.2v2.6"/><circle class="e" cx="12" cy="20" r="1"/>
    </g>
    <path class="t" d="M12 8.4 15.2 9.6v2.6c0 2-1.4 3.4-3.2 4.2-1.8-.8-3.2-2.2-3.2-4.2V9.6z"/>`),
  /** Heroes: a closed great-helm with a visor slit and a glacier plume. */
  heroes: S(`
    <path class="f" d="M5.2 21V11.4a6.8 6.8 0 0 1 13.6 0V21h-3.4l-1-2.2H9.6L8.6 21z"/>
    <path class="t" d="M12 1.8c1.8 1 2.6 2.3 2.4 4H9.6c-.2-1.7.6-3 2.4-4z"/>
    <rect class="k" x="6.6" y="10.4" width="10.8" height="2.6" rx=".9"/>
    <path class="d" d="M12 13v3.6"/>
    <path class="e" d="M8.4 16.4h1.4M14.2 16.4h1.4"/>
    <path class="h" d="M7.4 9.2a5 5 0 0 1 2.6-2.6"/>`),
  /** Journal: an open tome with a cyan bookmark and an ember seal. */
  journal: S(`
    <path class="f" d="M12 6.6c-2-1.4-5-1.7-8.6-1v13c3.6-.7 6.6-.4 8.6 1 2-1.4 5-1.7 8.6-1v-13c-3.6-.7-6.6-.4-8.6 1z"/>
    <path class="d" d="M12 6.6v13M6 9.4c1.4-.2 2.8-.1 4 .4M6 12.4c1.4-.2 2.8-.1 4 .4M14 9.8c1.2-.5 2.6-.6 4-.4"/>
    <path class="t" d="M16.4 4.9v6.3l1.3-1.1 1.3 1.1V4.6z"/>
    <circle class="e" cx="16" cy="14.6" r="1.4"/>
    <path class="h" d="M4.6 6.6c2.4-.3 4.6 0 6.2.9"/>`),
};
export type NavIcon = keyof typeof NAV_ICONS;
