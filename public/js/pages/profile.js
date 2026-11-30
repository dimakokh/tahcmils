import { api, auth, mediaUrl } from '../api.js';
import { h, fmtTime, toast, copyText, put } from '../utils.js';
import { avatar } from '../ui.js';
import { giftById } from '../gifts.js';
import { giftModal } from '../components/modals.js?v=4';
import { go } from '../router2.js';
import { loadChats } from '../live.js';

export function mount(root, ctx) {
  const inner = h('div', { class: 'page-in' });
  root.append(h('div', { class: 'page' }, inner));
  let id = ctx.params.id, dead = false;

  async function dm() { return (await api('POST', '/chats/dm', { userId: id, secret: false })).chatId; }

  async function load() {
    put(inner, h('div', { class: 'muted' }, 'Загрузка…'));
    try {
      const [u, av, gf, common, ct] = await Promise.all([
        api('GET', '/users/' + id),
        api('GET', `/users/${id}/avatars`).catch(() => ({ items: [] })),
        api('GET', `/users/${id}/gifts`).catch(() => ({ gifts: [] })),
        api('GET', `/users/${id}/common-groups`).catch(() => ({ chats: [] })),
        api('GET', '/contacts').catch(() => ({ contacts: [] }))]);
      if (!dead) render(u, av.items || [], gf.gifts || [], common.chats || [], (ct.contacts || []).includes(id));
    } catch (e) { put(inner, h('div', { class: 'err' }, e.message)); }
  }

  function render(u, avatars, gifts, common, isContact) {
    const self = u.id === auth.data.user.id;
    const banner = h('div', { class: 'banner', style: u.bannerColor ? `background-color:${u.bannerColor}` : '' });
    if (u.bannerUrl) mediaUrl(u.bannerUrl).then(url => { banner.style.backgroundImage = `url(${url})`; }).catch(() => {});
    const status = u.online ? 'в сети' : (u.lastSeenHidden || !u.lastSeenAt ? 'был(а) недавно' : 'был(а) ' + fmtTime(u.lastSeenAt));
    const name = u.deleted ? 'Удалённый аккаунт' : u.displayName;

    const counts = {};
    gifts.forEach(g => { counts[g.giftId] = (counts[g.giftId] || 0) + 1; });

    const btns = [];
    if (self) btns.push(h('button', { class: 'btn primary', onclick: () => go('/web/me') }, '✎ Редактировать'));
    else if (!u.deleted) {
      btns.push(h('button', { class: 'btn primary', onclick: async () => { try { go('/web/dialogs/' + await dm()); loadChats(); } catch (e) { toast(e.message); } } }, '💬 Написать'));
      btns.push(h('button', { class: 'btn', onclick: async () => {
        try { const cid = await dm(); giftModal(cid, () => { toast('Подарок отправлен'); load(); }); } catch (e) { toast(e.message); }
      } }, '🎁 Подарить'));
      btns.push(h('button', { class: 'btn', onclick: async () => {
        try { isContact ? await api('DELETE', '/contacts/' + id) : await api('POST', '/contacts/' + id); load(); } catch (e) { toast(e.message); }
      } }, isContact ? '− Из контактов' : '+ В контакты'));
      btns.push(h('button', { class: 'btn', onclick: async () => {
        try { u.isBlockedByMe ? await api('DELETE', '/blocked/' + id) : await api('POST', '/blocked/' + id); load(); } catch (e) { toast(e.message); }
      } }, u.isBlockedByMe ? 'Разблокировать' : 'Заблокировать'));
    }

    put(inner, 
      banner,
      h('div', { class: 'phead' }, avatar(u.deleted ? null : u.avatarUrl, name, 88),
        h('div', { style: 'padding-bottom:6px' }, h('div', { class: 'pname' }, name + (u.verified ? ' ✔️' : '') + (u.supporter ? ' ⭐' : '')),
          h('div', { class: 'muted' }, (u.username ? '@' + u.username + ' · ' : '') + (u.deleted ? '' : status)))),
      h('div', { class: 'chips' },
        u.isBot ? h('span', { class: 'chip' }, '🤖 бот') : null,
        u.birthday ? h('span', { class: 'chip' }, '🎂 ' + new Date(u.birthday).toLocaleDateString('ru', { day: 'numeric', month: 'long' })) : null,
        u.gender ? h('span', { class: 'chip' }, u.gender === 'male' ? '♂ мужской' : '♀ женский') : null,
        u.profileMusicTitle ? h('span', { class: 'chip' }, '🎵 ' + u.profileMusicTitle) : null,
        u.blockedMe ? h('span', { class: 'chip' }, 'Вас заблокировали') : null),
      u.bio ? h('p', { style: 'white-space:pre-wrap' }, u.bio) : null,
      h('div', { class: 'inline' }, btns),
      Object.keys(counts).length ? h('div', {}, h('h3', {}, `Подарки · ${gifts.length}`),
        h('div', { class: 'gifts' }, Object.entries(counts).map(([gid, n]) => {
          const g = giftById(gid), last = gifts.find(x => x.giftId === gid);
          return h('div', { class: 'gi', title: `${g?.name || gid} · ${last.giftPrice} 🪙${last.giftCaption ? ' · ' + last.giftCaption : ''}` }, g?.e || '🎁', n > 1 ? h('small', {}, '×' + n) : null);
        }))) : null,
      avatars.length > 1 ? h('div', {}, h('h3', {}, 'Фото профиля'), h('div', { class: 'strip' }, avatars.map(a => {
        const img = h('img', { alt: '', style: 'width:84px;height:84px;object-fit:cover;border-radius:14px' });
        const link = h('a', { target: '_blank', rel: 'noopener' }, img);
        mediaUrl(a.url).then(url => { img.src = url; link.href = url; }).catch(() => link.remove());
        return link;
      }))) : null,
      common.length ? h('div', {}, h('h3', {}, 'Общие группы'), h('div', { class: 'list' }, common.map(c => h('div', { class: 'li', onclick: () => go('/web/dialogs/' + c.id) }, avatar(c.avatarUrl, c.title, 36), h('div', { class: 't' }, c.title))))) : null);
  }

  load();
  return { update(c) { id = c.params.id; load(); }, destroy() { dead = true; } };
}
