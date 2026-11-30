// Лёгкое форматирование сообщений: без innerHTML, только DOM-узлы.
import { h } from './utils.js?v=12';
import { icon, iconButton } from './icons.js?v=12';

const FENCE = /```([a-zA-Z0-9_+#.-]*)\r?\n?([\s\S]*?)```/g;
const INLINE = /(`[^`\n]+`)|(\|\|[\s\S]+?\|\|)|(\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\))|(https?:\/\/[^\s<]+)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(_[^_\n]+_)|(~~[^~\n]+~~)/g;

function spoiler(text) {
  let el;
  el = h('span', { class: 'spoiler', title: 'Нажмите, чтобы показать', onclick: e => {
    if (e.target.closest('a')) return;
    e.stopPropagation();
    el.classList.toggle('shown');
  } }, ...inline(text));
  return el;
}

function inline(str) {
  const nodes = [];
  let last = 0;
  for (const m of String(str).matchAll(INLINE)) {
    if (m.index > last) nodes.push(document.createTextNode(str.slice(last, m.index)));
    const t = m[0];
    if (t[0] === '`') nodes.push(h('code', { class: 'ic' }, t.slice(1, -1)));
    else if (t.startsWith('||')) nodes.push(spoiler(t.slice(2, -2)));
    else if (t.startsWith('[')) nodes.push(h('a', { href: m[5], target: '_blank', rel: 'noopener noreferrer' }, m[4]));
    else if (/^https?:/i.test(t)) nodes.push(h('a', { href: t, target: '_blank', rel: 'noopener noreferrer' }, t));
    else if (t.startsWith('**')) nodes.push(h('b', {}, ...inline(t.slice(2, -2))));
    else if (t[0] === '*' || t[0] === '_') nodes.push(h('i', {}, ...inline(t.slice(1, -1))));
    else nodes.push(h('del', {}, ...inline(t.slice(2, -2))));
    last = m.index + t.length;
  }
  if (last < str.length) nodes.push(document.createTextNode(str.slice(last)));
  return nodes;
}

function codeBlock(lang, code) {
  const text = code.replace(/\r?\n$/, '');
  const copy = iconButton('copy', 'Копировать код', async e => {
    e.stopPropagation();
    try { await navigator.clipboard.writeText(text); copy.replaceChildren(icon('check', 16)); } catch {}
    setTimeout(() => copy.replaceChildren(icon('copy', 16)), 1200);
  });
  copy.classList.add('code-copy');
  return h('div', { class: 'code-wrap' },
    h('div', { class: 'code-head' }, h('span', {}, lang || 'code'), copy),
    h('pre', { class: 'code' }, h('code', {}, text)));
}

export function formatText(text) {
  const s = String(text ?? '');
  const out = [];
  let last = 0;
  for (const m of s.matchAll(FENCE)) {
    if (m.index > last) out.push(...inline(s.slice(last, m.index)));
    out.push(codeBlock(m[1], m[2]));
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(...inline(s.slice(last)));
  return out;
}
