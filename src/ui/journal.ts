/**
 * Home pursuit strip + expandable journal (pursuit, chapter contracts, mastery trials).
 * Owned by the progression workstream. Home imports `pursuitStrip()` and must not depend on
 * its internals. Stub until that workstream lands.
 */
import { h } from './dom';

export function pursuitStrip(): HTMLElement {
  return h('div', { class: 'pursuit-strip' });
}
