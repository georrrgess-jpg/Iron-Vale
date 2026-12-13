/**
 * Bottom-navigation icon set: one cohesive 24 px grid, 1.6 stroke, round joins. Shapes carry a role class and the
 * bar's CSS (src/ui/css/navbar.css) paints them: idle = outlined with a faint gold wash, active = filled with the
 * shared gold gradient, a dark-plum line and a small inner highlight.
 *   .f  main body (fill + line)     .d  detail line     .t  teal accent     .k  dark cut-out (visor, gate, slits)
 *   .h  inner highlight (active only)
 * Ids are prefixed `nv-`; the bar is built once so gradient ids never collide.
 */
const defs = `
<linearGradient id="nv-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3cc"/><stop offset=".45" stop-color="#f3c862"/><stop offset="1" stop-color="#b98322"/></linearGradient>
<linearGradient id="nv-teal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7af2e4"/><stop offset=".6" stop-color="#27aea6"/><stop offset="1" stop-color="#127069"/></linearGradient>`;

/** Shared <defs> block, injected once into the bar. */
export const NAV_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>${defs}</defs></svg>`;

const S = (body: string) => `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${body}</svg>`;

export const NAV_ICONS = {
  /** Home: a keep with three merlons, arched gate and slit windows. */
  home: S(`
    <path class="f" d="M4 20.5V6.2h3.1v2.4h3.3V6.2h3.2v2.4h3.3V6.2H20v14.3z"/>
    <path class="k" d="M9.6 20.5v-4.3a2.4 2.4 0 0 1 4.8 0v4.3z"/>
    <path class="d k" d="M6 11.2v2M18 11.2v2M12 10.6v1.6"/>
    <path class="h" d="M5.4 7.4v10M10.8 7.4v.01"/>`),
  /** Campaign: a folded map with a dashed route and a pin. */
  campaign: S(`
    <path class="f" d="M3 6.6l5.4-2 7.2 2 5.4-2v12.8l-5.4 2-7.2-2-5.4 2z"/>
    <path class="d" d="M8.4 4.6v12.8M15.6 6.6v12.8"/>
    <path class="d" stroke-dasharray="1.8 2.2" d="M5.2 15.6c1.6-.8 2.4-2.6 4.2-2.6s2.3 1 3.4.4"/>
    <path class="t" d="M17.2 14.2c-1.8-1.8-2.9-3.1-2.9-4.5a2.9 2.9 0 0 1 5.8 0c0 1.4-1.1 2.7-2.9 4.5z"/>
    <circle class="k" cx="17.2" cy="9.7" r="1"/>`),
  /** Armory: two crossed swords. */
  armory: S(`
    <g transform="rotate(36 12 12)">
      <path class="f" d="M12 1.8l1.35 2.1v11H10.65v-11z"/>
      <path class="f" d="M8.4 14.9h7.2v1.9H8.4z"/>
      <path class="d" d="M12 16.8v2.6"/><circle class="t" cx="12" cy="20.6" r="1"/>
    </g>
    <g transform="rotate(-36 12 12)">
      <path class="f" d="M12 1.8l1.35 2.1v11H10.65v-11z"/>
      <path class="f" d="M8.4 14.9h7.2v1.9H8.4z"/>
      <path class="d" d="M12 16.8v2.6"/><circle class="t" cx="12" cy="20.6" r="1"/>
    </g>`),
  /** Heroes: a closed helm with a visor slit and crest. */
  heroes: S(`
    <path class="f" d="M5.2 20.6V11.2a6.8 6.8 0 0 1 13.6 0v9.4h-3.2l-1.1-2.2h-6l-1.1 2.2z"/>
    <path class="t" d="M12 2.4v4.6"/>
    <rect class="k" x="6.6" y="10" width="10.8" height="2.8" rx="1.4"/>
    <path class="d" d="M12 12.8v3.4"/>
    <path class="h" d="M7.4 8.6a5 5 0 0 1 2.6-2.4"/>`),
  /** Journal: an open book with a ribbon. */
  journal: S(`
    <path class="f" d="M12 6.6c-2-1.4-5-1.7-8.6-1v13c3.6-.7 6.6-.4 8.6 1 2-1.4 5-1.7 8.6-1v-13c-3.6-.7-6.6-.4-8.6 1z"/>
    <path class="d" d="M12 6.6v13M6 9.4c1.4-.2 2.8-.1 4 .4M6 12.4c1.4-.2 2.8-.1 4 .4M14 9.8c1.2-.5 2.6-.6 4-.4M14 12.8c1.2-.5 2.6-.6 4-.4"/>
    <path class="t" d="M16.4 4.9v6.3l1.3-1.1 1.3 1.1V4.6z"/>`),
};
export type NavIcon = keyof typeof NAV_ICONS;
