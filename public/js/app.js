import { route, go, resolve, url } from './router2.js?v=17';
import { icon, iconButton } from './icons.js?v=17';
import { auth, api } from './api.js?v=17';
import { bus, h } from './utils.js?v=17';
import { state } from './state.js?v=17';
import { settings, saveSettings, applyTheme } from './settings.js?v=17';
import * as live from './live.js?v=17';
import * as login from './pages/login.js?v=17';
import * as dialogs from './pages/dialogs.js?v=17';
import * as profile from './pages/profile.js?v=17';
import * as me from './pages/me.js?v=17';
import * as search from './pages/search.js?v=17';
import * as settingsPage from './pages/settings.js?v=17';

applyTheme();
const root = document.getElementById('app');
let cur = null, shell = null, view = null, coinEl = null, ghostBtn = null, coinTimer = null;

// Маркер фокуса надёжен и для мыши, и для клавиатуры/тач-экранов.
document.addEventListener('focusin', e => {
  const el = e.target;
  if (!el.matches?.('input:not([type=checkbox]):not([type=file]),textarea,select')) return;
  el.classList.add('is-focused');
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#5b6cff';
  el.style.setProperty('border-color', accent, 'important');
  el.style.setProperty('box-shadow', `0 0 0 2px color-mix(in srgb, ${accent} 30%, transparent)`, 'important');
});
document.addEventListener('focusout', e => {
  const el = e.target;
  if (!el.matches?.('input,textarea,select')) return;
  el.classList.remove('is-focused');
  el.style.removeProperty('border-color');
  el.style.removeProperty('box-shadow');
});

const NAV = [['/web/dialogs', 'chat', 'Диалоги'], ['/web/search', 'search', 'Поиск'], ['/web/me', 'user', 'Профиль'], ['/web/settings', 'settings', 'Настройки']];

async function loadCoins() {
  try { state.coins = (await api('GET', '/coins')).coins; if (coinEl) coinEl.lastChild.textContent = state.coins; bus.emit('coinsvalue', state.coins); } catch {}
}

function markActive() {
  shell?.querySelectorAll('.rail [data-nav]').forEach(a => a.classList.toggle('on', location.pathname.startsWith(a.getAttribute('href'))));
  ghostBtn?.classList.toggle('on', settings.ghost);
}

function ensureShell() {
  if (shell) return;
  coinEl = h('a', { href: url('/web/me'), 'data-link': true, class: 'coin', title: 'Баланс' }, icon('coin', 22), h('small', {}, state.coins));
  ghostBtn = iconButton('ghost', 'Режим призрака', () => saveSettings({ ghost: !settings.ghost }), 'ghost');
  view = h('main', { class: 'view' });
  shell = h('div', { class: 'shell' },
    h('nav', { class: 'rail' }, ...NAV.map(([href, ic, t]) => {
      const a = h('a', { href: url(href), 'data-link': true, 'data-nav': true, class: 'ibtn', title: t, 'aria-label': t });
      a.append(icon(ic, 24));
      return a;
    }), h('span', { class: 'grow' }), ghostBtn, coinEl),
    view);
  root.replaceChildren(shell);
  loadCoins(); clearInterval(coinTimer); coinTimer = setInterval(loadCoins, 60000);
}

function show(name, page, ctx) {
  if (name !== 'login' && !auth.data) return go('/web/login', true);
  if (name === 'login' && auth.data) return go('/web/dialogs', true);
  if (cur && cur.name === name && cur.api?.update) { cur.api.update(ctx); return markActive(); }
  cur?.api?.destroy?.();
  document.body.classList.remove('dlg-open');
  let target;
  if (name === 'login') { shell = null; root.replaceChildren(); target = root; }
  else { ensureShell(); view.replaceChildren(); target = view; }
  cur = { name, api: page.mount(target, ctx) };
  markActive();
}

route('/', () => go('/web/dialogs', true));
route('/web', () => go('/web/dialogs', true));
route('/web/chats', () => go('/web/dialogs', true));
route('/web/chats/:id', c => go('/web/dialogs/' + c.params.id, true));
route('/web/login', c => show('login', login, c));
route('/web/dialogs', c => show('dialogs', dialogs, c));
route('/web/dialogs/:id', c => show('dialogs', dialogs, c));
route('/web/search', c => show('search', search, c));
route('/web/profile/:id', c => show('profile', profile, c));
route('/web/me', c => show('me', me, c));
route('/web/settings', c => show('settings', settingsPage, c));

bus.on('coins', loadCoins);
bus.on('settings', markActive);
bus.on('logout', () => { live.stop(); cur?.api?.destroy?.(); cur = null; shell = null; clearInterval(coinTimer); state.chats = []; state.msgs.clear(); go('/web/login', true); });
bus.on('login', () => { live.start(); go('/web/dialogs', true); });

if (auth.data) live.start();
resolve();
