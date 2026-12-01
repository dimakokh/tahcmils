import { h } from './utils.js?v=26';
import { mediaUrl } from './api.js?v=26';
import { icon, iconButton } from './icons.js?v=26';

const ICONS = { '✚': 'plus', '＋': 'plus', '🔍': 'search', '⋮': 'more', '🗄': 'archive', '✕': 'close', '🔔': 'bell', '🔕': 'bellOff', '⏳': 'clock', '🎁': 'gift', '📊': 'poll', '↩': 'reply', '📌': 'pin', '✎': 'edit', '🗑': 'trash' };
export const ibtn = (text, title, onclick) => ICONS[text]
  ? iconButton(ICONS[text], title, onclick)
  : h('button', { class: 'ibtn', title, onclick }, text);

export function avatar(url, name, size = 44) {
  const el = h('div', { class: 'ava', style: `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px` },
    (name || '?').trim()[0]?.toUpperCase() || '?');
  if (url) mediaUrl(url).then(u => {
    const vid = /\.(mp4|webm|mov)$/i.test(url);
    const m = vid ? h('video', { src: u, autoplay: true, loop: true, muted: true, playsinline: true }) : h('img', { src: u, alt: '' });
    m.onerror = () => m.remove();
    el.textContent = ''; el.append(m);
  }).catch(() => {});
  return el;
}

export function modal(title, body, actions = []) {
  const close = () => { back.remove(); document.removeEventListener('keydown', esc); };
  const esc = e => { if (e.key === 'Escape') close(); };
  const back = h('div', { class: 'modal-back', onpointerdown: e => { if (e.target === back) close(); } },
    h('div', { class: 'modal' },
      h('div', { class: 'modal-head' }, h('b', {}, title), iconButton('close', 'Закрыть', close)),
      h('div', { class: 'modal-body' }, body),
      actions.length ? h('div', { class: 'modal-foot' }, actions) : null));
  document.body.append(back);
  document.addEventListener('keydown', esc);
  return { close };
}

export function contextMenu(e, items) {
  document.querySelectorAll('.menu').forEach(m => m.remove());
  const menu = h('div', { class: 'menu' });
  const close = () => { menu.remove(); document.removeEventListener('pointerdown', off, true); };
  const off = ev => { if (!menu.contains(ev.target)) close(); };
  for (const it of items) {
    if (!it) continue;
    if (it.info) menu.append(h('div', { class: 'menu-info' + (it.ghost ? ' ghost-info' : '') }, it.info));
    else if (it.row) menu.append(h('div', { class: 'menu-row' }, it.row.map(em => h('button', { onclick: () => { close(); it.onpick(em); } }, em))));
    else menu.append(h('button', { class: 'menu-item' + (it.danger ? ' danger' : ''), onclick: () => { close(); it.onclick(); } },
      it.icon ? h('span', { class: 'inline' }, icon(it.icon, 18), it.label) : it.label));
  }
  document.body.append(menu);
  // zoom на <html> масштабирует getBoundingClientRect, а style.left считается в CSS-пикселях,
  // поэтому все прямоугольники переводим в одно (немасштабированное) пространство.
  const z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
  const unzoom = r => r && ({ left: r.left / z, top: r.top / z, right: r.right / z, bottom: r.bottom / z });
  const anchor = unzoom(e.currentTarget?.getBoundingClientRect?.());
  const fromButton = e.type !== 'contextmenu' && !!anchor;
  // ПКМ позиционируется в координатах окна, а не относительно ленты,
  // иначе меню уезжает от курсора к левому краю панели сообщений.
  const box = fromButton ? (e.currentTarget?.closest?.('.msgs, .thread, .dlg, .view') || document.documentElement) : document.documentElement;
  const cr = box === document.documentElement
    ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
    : (unzoom(box.getBoundingClientRect?.()) || { left: 0, top: 0, right: innerWidth, bottom: innerHeight });
  const pad = 4, gap = 0, mw = menu.offsetWidth, mh = menu.offsetHeight;
  let x = fromButton ? anchor.left : (e.clientX ?? anchor?.left ?? pad);
  let y = fromButton ? anchor.bottom + gap : (e.clientY ?? anchor?.bottom ?? pad);
  // ПКМ: меню остаётся прямо под курсором; если внизу мало места — сдвигаем к краю,
  // а не перепрыгиваем наверх всей строки. Для кнопки «⋯» оставляем разворот над ней.
  if (y + mh > cr.bottom - pad) y = fromButton && anchor ? anchor.top - mh : cr.bottom - mh - pad;
  // Сдвигаем ровно настолько, насколько меню выходит за край, а не к правому краю кнопки
  if (x + mw > cr.right - pad) x -= x + mw - (cr.right - pad);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
  x = clamp(x, cr.left + pad, cr.right - mw - pad);
  y = clamp(y, cr.top + pad, cr.bottom - mh - pad);
  x = clamp(x, pad, innerWidth - mw - pad);
  y = clamp(y, pad, innerHeight - mh - pad);
  menu.style.left = x + 'px'; menu.style.top = y + 'px';
  setTimeout(() => document.addEventListener('pointerdown', off, true));
  return close;
}

export function confirmBox(text, ok = 'Да', danger = false) {
  return new Promise(res => {
    let done = false;
    const fin = v => { if (!done) { done = true; res(v); } };
    const m = modal('Подтверждение', h('p', {}, text), [
      h('button', { class: 'btn', onclick: () => { m.close(); fin(false); } }, 'Отмена'),
      h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => { m.close(); fin(true); } }, ok)]);
  });
}

export function askText(title, value = '', multiline = false) {
  return new Promise(res => {
    const inp = h(multiline ? 'textarea' : 'input', { rows: 4, class: 'full' });
    inp.value = value;
    const m = modal(title, inp, [
      h('button', { class: 'btn', onclick: () => { m.close(); res(null); } }, 'Отмена'),
      h('button', { class: 'btn primary', onclick: () => { m.close(); res(inp.value); } }, 'ОК')]);
    inp.focus();
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !multiline) { m.close(); res(inp.value); } });
  });
}
