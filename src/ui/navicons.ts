/**
 * Bottom-navigation icon set: hand-authored multi-colour SVG, drawn for a 28–34 px footprint.
 * Palette: teal (action), gold (trim), steel (metal) and plum (cloth / outline), with one controlled
 * bevel gradient per material and a dark plum outline so every silhouette survives at 28 px.
 * Ids are prefixed `nv-` and the bar is built once (one shared component), so gradient ids never collide.
 */
const OUT = '#2a1630';
const W = 'stroke="#2a1630" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"';

const defs = `
<linearGradient id="nv-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0c2"/><stop offset=".5" stop-color="#f2c35e"/><stop offset="1" stop-color="#b9801f"/></linearGradient>
<linearGradient id="nv-teal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6ff0e2"/><stop offset=".55" stop-color="#25aaa3"/><stop offset="1" stop-color="#0f625e"/></linearGradient>
<linearGradient id="nv-steel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".45" stop-color="#c9d3e2"/><stop offset="1" stop-color="#6c7890"/></linearGradient>
<linearGradient id="nv-plum" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a6fa8"/><stop offset=".6" stop-color="#5a4470"/><stop offset="1" stop-color="#3a2b4c"/></linearGradient>
<linearGradient id="nv-page" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff8e6"/><stop offset="1" stop-color="#ead3a6"/></linearGradient>`;

/** Shared <defs> block, injected once into the bar. */
export const NAV_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>${defs}</defs></svg>`;

const S = (body: string) => `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${body}</svg>`;

export const NAV_ICONS = {
  /** Home: a bold keep silhouette (gold walls, three towers, teal arched gate, plum slit windows) that reads at 28 px. */
  home: S(`
    <path d="M3 28V11h1.8V8.4H7V11h1.4V8.4h2.2V4.6h2.2V7h2.1V4.6h2.2V7h2.1V4.6h2.2v3.8h2.2V11H25V8.4h2.2V11H29v17z" fill="url(#nv-gold)" ${W}/>
    <path d="M10.6 11v17M21.4 11v17" stroke="#b9801f" stroke-width="1.1" opacity=".8"/>
    <path d="M12.4 28v-6.2a3.6 3.6 0 0 1 7.2 0V28z" fill="url(#nv-teal)" stroke="${OUT}" stroke-width="1.3"/>
    <rect x="5.9" y="14.2" width="1.9" height="4.4" rx=".95" fill="#4a3560"/>
    <rect x="24.2" y="14.2" width="1.9" height="4.4" rx=".95" fill="#4a3560"/>
    <rect x="15.05" y="11" width="1.9" height="4" rx=".95" fill="#4a3560"/>`),
  /** Campaign: a folded three-panel map with a dashed route and a teal route marker. */
  campaign: S(`
    <path d="M3.5 8.6 11 5.8l10 2.8 7.5-2.8v18.6L21 27.2l-10-2.8-7.5 2.8z" fill="url(#nv-page)" ${W}/>
    <path d="M11 5.8v18.6M21 8.6v18.6" stroke="#b98d52" stroke-width="1.3"/>
    <path d="M11 5.8l10 2.8v18.6l-10-2.8z" fill="#d9bb82" opacity=".55"/>
    <path d="M6.5 22.5c2.5-1 3.5-4 6.5-4.5s4.5 1.5 7-1" fill="none" stroke="#6b3f8f" stroke-width="1.6" stroke-dasharray="2 2" stroke-linecap="round"/>
    <path d="M22.6 18.6c-2.6-2.7-4-4.6-4-6.6a4 4 0 0 1 8 0c0 2-1.4 3.9-4 6.6z" fill="url(#nv-teal)" ${W}/>
    <circle cx="22.6" cy="12" r="1.5" fill="#f5d58c" stroke="${OUT}" stroke-width=".9"/>`),
  /** Armory: a sheathed blade, diagonal: gold crossguard, plum grip, teal scabbard with gold fittings. */
  armory: S(`
    <g transform="rotate(45 16 16) translate(16 16) scale(1.16) translate(-16 -16)">
      <path d="M12.4 13h7.2v12.2L16 29.6l-3.6-4.4z" fill="url(#nv-teal)" ${W}/>
      <path d="M12.4 16.2h7.2v2.2h-7.2zM14.2 26.2 16 28.6l1.8-2.4z" fill="url(#nv-gold)" stroke="${OUT}" stroke-width="1.1"/>
      <rect x="8.6" y="10" width="14.8" height="3.6" rx="1.8" fill="url(#nv-gold)" ${W}/>
      <rect x="14.2" y="4.2" width="3.6" height="6.2" rx="1" fill="url(#nv-plum)" ${W}/>
      <circle cx="16" cy="3.2" r="2.3" fill="url(#nv-teal)" ${W}/>
      <path d="M14.6 19.6v5" stroke="#bff7ef" stroke-width="1.2" stroke-linecap="round" opacity=".85"/>
    </g>`),
  /** Heroes: Garrick's closed steel helm with a narrow visor slit, gold gorget trim and a teal plume. */
  heroes: S(`
    <path d="M17 6.2C15 1.4 7 .6 2.4 4.8 1 6.2.6 9 1.4 12.4 2.8 9.6 5 8.6 7.6 9.2 9.2 7 12.6 5.8 17 6.2z" fill="url(#nv-teal)" ${W}/>
    <path d="M3.4 8.6c1.4-2.4 4.2-3.8 7.6-3.6" stroke="#bff7ef" stroke-width="1" stroke-linecap="round" fill="none" opacity=".8"/>
    <path d="M6.6 28.6V14.8c0-6.6 4-9.8 9.4-9.8s9.4 3.2 9.4 9.8v13.8z" fill="url(#nv-steel)" ${W}/>
    <path d="M16 5.2v8.6" stroke="#7d889c" stroke-width="1.4"/>
    <rect x="8.4" y="13.6" width="15.2" height="3" rx="1.4" fill="${OUT}"/>
    <path d="M12.8 19.8h.01M16 19.8h.01M19.2 19.8h.01M14.4 22.4h.01M17.6 22.4h.01" stroke="${OUT}" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M5.6 25h20.8v4.4H5.6z" fill="url(#nv-gold)" ${W}/>`),
  /** Journal: an open book on a plum cover, gold-edged pages and a small teal ribbon. */
  journal: S(`
    <path d="M2.6 9.4C7 7.6 12 7.8 16 10c4-2.2 9-2.4 13.4-.6v16.4C25 24.4 20 24.6 16 27c-4-2.4-9-2.6-13.4-1.2z" fill="url(#nv-plum)" ${W}/>
    <path d="M4.6 8.4C8.4 6.8 12.6 7 16 9.4v15.6c-3.4-2.2-7.6-2.4-11.4-1.4z" fill="url(#nv-page)" ${W}/>
    <path d="M27.4 8.4C23.6 6.8 19.4 7 16 9.4v15.6c3.4-2.2 7.6-2.4 11.4-1.4z" fill="url(#nv-page)" ${W}/>
    <path d="M7.4 12.4c2-.5 4-.3 6 .6M7.4 15.6c2-.5 4-.3 6 .6M7.4 18.8c2-.5 4-.3 6 .6M18.6 13c2-.9 4-1.1 6-.6M18.6 16.2c2-.9 4-1.1 6-.6" stroke="#b98d52" stroke-width="1.1" stroke-linecap="round"/>
    <path d="M19.4 18.2v11.2l1.7-1.6 1.7 1.6V17.4z" fill="url(#nv-teal)" stroke="${OUT}" stroke-width="1.2" stroke-linejoin="round"/>`),
};
export type NavIcon = keyof typeof NAV_ICONS;
