import { h } from '../dom';
import { register, tabBar } from '../../app/app';
// TODO: placeholder registered so the app boots while this screen is built.
register('combat', () => { const el = h('div', null, h('div', { class: 'ribbon-wrap', style: { marginTop: '40px' } }, h('h1', { class: 'ribbon' }, 'combat'))); el.appendChild(tabBar('home')); return { el }; });
