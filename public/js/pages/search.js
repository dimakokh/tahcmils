import { api } from '../api.js?v=72';
import { h, toast, put } from '../utils.js?v=72';
import { avatar } from '../ui.js?v=72';
import { go } from '../router2.js?v=72';
import { loadChats } from '../live.js?v=72';
import { newGroupModal, joinByLink } from '../components/modals.js?v=72';
import { icon } from '../icons.js?v=72';

export function mount(root) {
  const res = h('div', {});
  const q = h('input', { class: 'full', placeholder: 'Ник или имя, @ можно', autofocus: true });
  root.append(h('div', { class: 'page' }, h('div', { class: 'page-in' },
    h('h2', {}, 'Поиск'), q,
    h('div', { class: 'inline', style: 'margin:12px 0' },
      h('button', { class: 'btn', onclick: () => newGroupModal(id => go('/web/dialogs/' + id)) }, icon('plus', 18), 'Создать группу'),
      h('button', { class: 'btn', onclick: () => joinByLink(id => go('/web/dialogs/' + id)) }, icon('link', 18), 'Вступить по ссылке')),
    res)));

  const joinPublic = async g => {
    try { const r = await api('POST', `/chats/${g.id}/join`); await loadChats(); r.status === 'joined' ? go('/web/dialogs/' + r.chatId) : toast('Заявка отправлена'); } catch (e) { toast(e.message); }
  };
  const groupRow = g => h('div', { class: 'li', onclick: () => joinPublic(g) }, avatar(g.avatarUrl, g.title, 40),
    h('div', { class: 'grow' }, h('div', { class: 't' }, g.title), h('div', { class: 's' }, `${g.isChannel ? 'Канал' : 'Группа'} · ${g.memberCount} · ${g.publicUsername ? '@' + g.publicUsername : ''}`)),
    h('span', { class: 'btn sm' }, 'Вступить'));

  async function run() {
    const v = q.value.trim().replace(/^@/, '');
    try {
      if (!v) {
        const r = await api('GET', '/channels');
        put(res, h('h3', {}, 'Каталог каналов'), h('div', { class: 'list' }, r.channels.map(groupRow)));
        return;
      }
      const r = await api('GET', '/users/search?q=' + encodeURIComponent(v));
      put(res, 
        r.users.length ? h('h3', {}, 'Люди') : null,
        h('div', { class: 'list' }, r.users.map(u => h('div', { class: 'li', onclick: () => go('/web/profile/' + u.id) }, avatar(u.avatarUrl, u.displayName, 40),
          h('div', { class: 'grow' }, h('div', { class: 't inline' }, u.displayName, u.verified ? icon('check', 14) : null, u.supporter ? h('span', { class: 'fav' }, icon('starFilled', 14)) : null), h('div', { class: 's' }, '@' + u.username))))),
        r.groups.length ? h('h3', {}, 'Группы и каналы') : null,
        h('div', { class: 'list' }, r.groups.map(groupRow)),
        !r.users.length && !r.groups.length ? h('div', { class: 'muted pad' }, 'Ничего не найдено') : null);
    } catch (e) { toast(e.message); }
  }
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 350); });
  run(); q.focus();
  return { destroy() { clearTimeout(t); } };
}
