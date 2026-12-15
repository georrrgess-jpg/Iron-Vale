/**
 * Saving UI: the Settings "Progress" section (status, Save now, Save code, Reset), the Save code export/import modal,
 * the Reset confirmation and the two once-only notes. Logic lives in store.ts / app/cloud.ts / core/savesync.ts.
 */
import { h } from './dom';
import { toast } from './dom';
import { button, ribbon, openSettings } from './components';
import { app, openModal, closeModal } from '../app/app';
import { store } from '../app/store';
import { cloud, currentStatus } from '../app/cloud_boot';
import { describeStatus, type StatusView } from '../app/cloud';
import type { SaveState } from '../core/types';
import { CODE_ERRORS, decodeSaveCode, encodeSaveCode, saveSummary } from '../core/savesync';

const futureLocked = () => store.status === 'future_version';

// ---------------- Settings section ----------------

/** When the current connection attempt started (page load, or the last tap on retry). */
let connectingSince = typeof performance !== 'undefined' && performance.timeOrigin ? performance.timeOrigin : Date.now();
const hasPlatform = () => typeof (window as unknown as { claude?: { use?: unknown } }).claude?.use === 'function';
/** The honest status line: no "connecting" without a platform, and a fallback with retry when connecting drags on. */
export function saveStatusView(now = Date.now()): StatusView {
  const s = currentStatus() ?? { state: hasPlatform() ? 'connecting' : 'unavailable', lastSyncedAt: null, dirtySince: null, error: null, pendingRemote: false, disabledReason: null } as const;
  return describeStatus(s, now, !store.storageFailing || s.state === 'ready', { platform: hasPlatform(), connectingSince });
}

export function progressSection(): HTMLElement {
  const dot = h('i', { class: 'sv-dot', 'aria-hidden': 'true' });
  const txt = h('span', { class: 'sv-text' });
  const row = h('button', { class: 'save-status', type: 'button', 'aria-live': 'polite' }, dot, txt);
  let seen = false;
  const paint = () => {
    const v = saveStatusView();
    txt.textContent = v.text;
    row.dataset.tone = v.tone;
    row.classList.toggle('tap', v.canRetry);
    row.setAttribute('aria-label', v.canRetry ? `${v.text}. Tap to retry` : v.text);
  };
  row.addEventListener('click', () => { if (saveStatusView().canRetry) { connectingSince = Date.now(); cloud()?.retry(); toast('Trying again'); paint(); } });
  paint();
  const off = cloud()?.subscribe(() => { if (row.isConnected) { seen = true; paint(); } else if (seen) off?.(); });
  // repaint often enough that the slow-connect fallback appears on time (cheap: one text node)
  const timer = window.setInterval(() => { if (row.isConnected) { seen = true; paint(); } else if (seen) clearInterval(timer); }, 2000);

  const saveBtn = button('Save now', 'plum sm wide', async () => {
    store.flush();
    const eng = cloud();
    if (!eng || !hasPlatform()) { toast('Saved on this device'); paint(); return; }
    saveBtn.disabled = true;
    const ok = await eng.saveNow();
    saveBtn.disabled = false;
    paint();
    toast(ok ? 'Saved to your account' : 'Saved on this device. Your account could not be reached.');
  }, 'check');
  const codeBtn = button('Save code', 'plum sm wide', () => openSaveCode('copy'));
  const resetBtn = button('Reset progress', 'danger sm wide', () => openReset());
  const note = futureLocked() ? h('small', { class: 'sv-note' }, 'A newer version of Ironvale holds this device\'s real save. Reset is off until you update.') : null;
  if (futureLocked()) resetBtn.disabled = true;
  return h('section', { class: 'set-sec save-sec' }, h('h3', null, 'Progress'), row, h('div', { class: 'sv-actions' }, saveBtn, codeBtn), resetBtn, note);
}

// ---------------- Save code ----------------

async function copyText(text: string, ta: HTMLTextAreaElement): Promise<boolean> {
  try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; } } catch { /* fall through */ }
  try { ta.focus(); ta.select(); ta.setSelectionRange(0, text.length); return document.execCommand('copy'); } catch { return false; }
}

export function openSaveCode(tab: 'copy' | 'paste' = 'copy', back: () => void = () => openSettings()): void {
  const body = h('div', { class: 'sc-body' });
  const mk = (label: string, t: 'copy' | 'paste') => h('button', { class: 'chip sc-tab' + (t === tab ? ' on' : ''), type: 'button', 'aria-pressed': String(t === tab), onclick: () => { closeModal(); openSaveCode(t, back); } }, label);
  const panel = h('div', { class: 'panel save-panel' },
    ribbon('Save code', true),
    h('div', { class: 'sc-tabs' }, mk('Copy code', 'copy'), mk('Paste code', 'paste')),
    body,
    button('Done', 'wide', () => closeModal()));
  openModal(panel, { onClose: back });
  if (tab === 'copy') buildCopy(body); else buildPaste(body, back);
}

function buildCopy(body: HTMLElement): void {
  const ta = h('textarea', { class: 'sc-text', readonly: true, rows: '5', 'aria-label': 'Save code', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off' });
  ta.value = 'Preparing…';
  const msg = h('p', { class: 'sc-msg', 'aria-live': 'polite' });
  let code = '';
  const copy = button('Copy code', 'gold wide', async () => {
    if (!code) return;
    const ok = await copyText(code, ta);
    msg.textContent = ok ? 'Copied. Keep it somewhere safe, like a note to yourself.' : 'Code selected. Press and hold it, then choose Copy.';
    if (!ok) { ta.focus(); ta.select(); }
  });
  copy.disabled = true;
  ta.addEventListener('focus', () => ta.select());
  const s = saveSummary(store.save);
  body.append(
    h('p', { class: 'sc-help' }, 'Your progress as a line of text. Paste it into Ironvale on any device to carry on from here.'),
    ta, copy, msg,
    h('small', { class: 'sc-meta' }, `${s.stars} ${s.stars === 1 ? 'star' : 'stars'}, ${s.heroes} ${s.heroes === 1 ? 'hero' : 'heroes'}, ${s.weapons} ${s.weapons === 1 ? 'weapon' : 'weapons'}${s.inFight ? ', a fight in progress' : ''}`));
  void encodeSaveCode(store.save).then((c) => { code = c; ta.value = c; copy.disabled = false; }).catch(() => { ta.value = ''; msg.textContent = 'Could not build the code. Try again.'; });
}

function buildPaste(body: HTMLElement, back: () => void): void {
  const ta = h('textarea', { class: 'sc-text', rows: '5', placeholder: 'IVSAVE1.…', 'aria-label': 'Paste your save code', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off' });
  const msg = h('p', { class: 'sc-msg bad', role: 'alert' });
  const paste = button('Paste from clipboard', 'plum sm wide', async () => {
    try { const t = await navigator.clipboard.readText(); ta.value = t; msg.textContent = ''; }
    catch { msg.textContent = 'Your browser did not allow that. Press and hold the box, then choose Paste.'; ta.focus(); }
  });
  const check = button('Check code', 'gold wide', async () => {
    msg.textContent = '';
    const r = await decodeSaveCode(ta.value);
    if (!r.ok) { msg.textContent = CODE_ERRORS[r.error]; return; }
    confirmImport(r.save, back);
  });
  if (futureLocked()) { check.disabled = true; body.append(h('p', { class: 'sc-msg bad' }, 'Update Ironvale first: this device holds a save from a newer version.')); }
  body.append(h('p', { class: 'sc-help' }, 'Paste a code to replace the progress on this device with it.'), ta, paste, check, msg);
}

function confirmImport(next: SaveState, back: () => void): void {
  const incoming = saveSummary(next), current = saveSummary(store.save);
  const line = (l: string, s: ReturnType<typeof saveSummary>) => h('li', null, h('b', null, l), h('span', null, `${s.stars} ${s.stars === 1 ? 'star' : 'stars'}, ${s.heroes} ${s.heroes === 1 ? 'hero' : 'heroes'}, ${s.weapons} ${s.weapons === 1 ? 'weapon' : 'weapons'}`));
  const panel = h('div', { class: 'panel carry-panel save-confirm' },
    ribbon('Load this progress?', true),
    h('ul', { class: 'carry-list sc-compare' }, line('In the code', incoming), line('On this device now', current)),
    h('p', null, 'This replaces the progress on this device and in your account. What you have now stays on this device as a backup.'),
    button('Replace progress', 'gold wide', () => {
      store.importSave(next);
      closeModal();
      app.refreshAfterRestore();
      toast('Progress loaded');
    }),
    button('Cancel', 'plum sm wide', () => { closeModal(); }));
  openModal(panel, { onClose: back });
}

// ---------------- Reset ----------------

export function openReset(): void {
  const input = h('input', { class: 'rs-input', type: 'text', placeholder: 'Type RESET', 'aria-label': 'Type RESET to confirm', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
  const msg = h('p', { class: 'sc-msg', 'aria-live': 'polite' });
  const go = button('Erase everything', 'danger wide', async () => {
    if (input.value.trim().toUpperCase() !== 'RESET') return;
    go.disabled = true; msg.textContent = 'Erasing…';
    const r = await store.resetAll();
    closeModal();
    app.clearCache();
    app.reset('title');
    toast(r.cloud === 'pending' ? 'Progress reset. Your account copy will be cleared when it can be reached.' : 'Progress reset');
  });
  go.disabled = true;
  input.addEventListener('input', () => { go.disabled = input.value.trim().toUpperCase() !== 'RESET'; });
  const panel = h('div', { class: 'panel carry-panel reset-panel' },
    ribbon('Reset progress', true),
    h('h2', null, 'Erase everything?'),
    h('p', null, 'Your heroes, gear, stars, chests and tokens will be deleted from this device and from your account. This cannot be undone.'),
    h('p', null, 'Want a copy first? Make a Save code.'),
    button('Make a Save code', 'plum sm wide', () => openSaveCode('copy', () => openReset())),
    input, go, msg,
    button('Keep my progress', 'plum sm wide', () => closeModal()));
  openModal(panel, { onClose: () => openSettings() });
}

// ---------------- once-only notes ----------------

export function openSaveNote(): void {
  if (app.modalLayer) return;
  store.setFlag('saveNoteSeen');
  const panel = h('div', { class: 'panel carry-panel save-note-panel' },
    ribbon('Your progress', true),
    h('h2', null, 'Saved automatically'),
    h('p', null, 'Ironvale keeps your progress on this device, and in your account when you are signed in to the artifact.'),
    h('p', null, 'Settings > Progress shows how saving is doing and has a Save code you can keep to carry your progress anywhere.'),
    button('Got it', 'gold wide', () => closeModal()),
    button('Open Settings', 'plum sm wide', () => openSettings()));
  openModal(panel);
}

export function openStorageWarning(): void {
  if (app.modalLayer) return;
  const panel = h('div', { class: 'panel carry-panel save-note-panel' },
    ribbon('Not saved', true),
    h('h2', null, 'This device cannot keep your progress'),
    h('p', null, 'Your browser is not letting Ironvale store anything, and your account is not reachable. Progress will be lost when you close the game.'),
    h('p', null, 'Copy a Save code now and keep it somewhere safe.'),
    button('Make a Save code', 'gold wide', () => openSaveCode('copy', () => undefined)),
    button('Not now', 'plum sm wide', () => closeModal()));
  openModal(panel);
}
