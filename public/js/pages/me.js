import { api, auth, mediaUrl } from '../api.js?v=82';
import { h, toast, copyText, put, getAnonEditCookie, setAnonEditCookie } from '../utils.js?v=82';
import { avatar, askText, confirmBox } from '../ui.js?v=82';
import { state } from '../state.js?v=82';
import { bus } from '../utils.js?v=82';
import { go } from '../router2.js?v=82';
import { icon } from '../icons.js?v=82';
import { isMilsAnon, ANON_WARNING } from '../anon.js?v=82';
import { settings } from '../settings.js?v=82';
import { ensureAnonAssets } from '../anon-assets.js?v=82';

export function mount(root) {
  const inner = h('div', { class: 'page-in' });
  root.append(h('div', { class: 'page' }, inner));
  let dead = false;
  const off = bus.on('coinsvalue', () => { if (!dead) draw(); });
  let user = auth.data.user, avatars = [];
  // Разблокировка MilsAnon живёт до перезагрузки страницы, а не до
  // ближайшей перерисовки после сохранения.
  // Но также есть cookie для постоянного включения "анонимного редактирования"
  let anonUnlocked = getAnonEditCookie();

  const saveUser = u => { user = u; auth.set({ ...auth.data, user: u }); };

  async function load() {
    try { saveUser((await api('GET', '/auth/me')).user); } catch {}
    try { avatars = (await api('GET', `/users/${user.id}/avatars`)).items || []; } catch {}
    await syncAssets();
    draw();
  }

  // Если включено «Сменить всё равно», держим аватар и баннер MilsAnon
  // в актуальном цвете темы. Одинаковый хэш — ничего не перезагружаем.
  async function syncAssets(force = false) {
    if (!isMilsAnon(user) || !anonUnlocked) return;
    try {
      const res = await ensureAnonAssets(user, settings.theme, settings.accent, { force });
      if (res?.user) saveUser({ ...user, ...res.user });
    } catch {}
  }

  async function upload(kind, file) {
    if (!file) return;
    if (isMilsAnon(user)) { toast('У MilsAnon аватар и баннер создаются автоматически'); return; }
    const fd = new FormData(); fd.append('file', file);
    try { saveUser(await api('POST', '/profile/' + kind, fd)); await load(); toast('Готово'); } catch (e) { toast(e.message); }
  }

  function draw() {
    if (dead) return;
    const u = user;
    const anon = isMilsAnon(u);
    const locked = anon && !anonUnlocked;
    const name = h('input', { class: 'full', value: u.displayName || '', maxlength: 64, disabled: locked });
    const bio = h('textarea', { class: 'full', rows: 4, maxlength: 200, placeholder: 'Напишите пару слов о себе…' }); bio.value = u.bio || '';
    const bday = h('input', { type: 'date', value: u.birthday || '' });
    const gender = h('select', {}, [['', 'не указан'], ['male', 'мужской'], ['female', 'женский']].map(([v, t]) => h('option', { value: v, selected: (u.gender || '') === v }, t)));
    const showB = h('input', { type: 'checkbox', checked: !!u.showBirthday }), showG = h('input', { type: 'checkbox', checked: !!u.showGender });
    const color = h('input', { type: 'color', value: u.bannerColor || '#5b6cff' });
    const avInp = h('input', { type: 'file', accept: 'image/*,video/mp4,video/webm', class: 'hidden', onchange: e => upload('avatar', e.target.files[0]) });
    const bnInp = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: e => upload('banner', e.target.files[0]) });
    const uname = h('input', { value: u.username || '', maxlength: 24, placeholder: '5–24 символа: A–Z a–z 0–9 _', disabled: locked });
    const profileLink = h('a', { class: 'profile-link', href: 'https://slimchat.me/g/' + encodeURIComponent(u.username || ''), target: '_blank', rel: 'noopener noreferrer' }, 'slimchat.me/g/' + (u.username || ''));
    const nickSave = h('button', { class: 'btn', disabled: locked }, 'Сменить');
    const profileSave = h('button', { class: 'btn primary', disabled: locked }, 'Сохранить');
    const unlock = h('button', { class: 'btn sm danger', disabled: anonUnlocked, onclick: () => {
      anonUnlocked = true;
      setAnonEditCookie(true);
      syncAssets(true).then(draw);
      toast('Анонимное редактирование включено и сохранено в куки');
    } }, anonUnlocked ? 'Анонимное редактирование включено' : 'Сменить всё равно');

    // Одна галочка вместо разовой разблокировки: состояние живёт в куки,
    // поэтому после перезагрузки профиль остаётся редактируемым.
    const anonEditCheck = h('input', {
      type: 'checkbox',
      checked: anonUnlocked,
      onchange: async e => {
        anonUnlocked = e.target.checked;
        setAnonEditCookie(anonUnlocked);
        if (anonUnlocked) {
          try {
            const res = await ensureAnonAssets(user, settings.theme, settings.accent, { force: true });
            if (res?.user) saveUser({ ...user, ...res.user });
            toast('Анонимное редактирование включено: аватар и баннер MilsAnon');
          } catch (err) {
            toast('Не удалось обновить аватар/баннер: ' + (err.message || err));
          }
        } else {
          toast('Анонимное редактирование выключено');
        }
        draw();
      }
    });

    const anonWarn = anon ? h('div', { class: 'anon-warn anon-warn-block' },
      icon('shield', 18),
      h('div', {},
        h('b', {}, 'Анонимный аккаунт MilsAnon'),
        h('p', {}, ANON_WARNING),
        h('label', { class: 'switch' }, anonEditCheck, ' Сменить всё равно (анонимное редактирование)'),
        h('p', { class: 'muted small' }, 'Включите один раз — выбор сохранится в куки. Пока режим включён, аватар и баннер заменяются фирменными MilsAnon в цветах вашей темы; при смене темы или акцента они обновятся автоматически.'),
        unlock)) : null;
    const promo = h('div', { class: 'anon-promo' },
      h('div', { class: 'anon-promo-badge' }, icon('sparkle', 16), 'TahcMils'),
      h('div', { class: 'anon-promo-title' }, 'Немного о себе — и чуть больше удобства'),
      h('p', { class: 'anon-promo-text' }, 'TahcMils — лёгкий клиент для SlimChat: быстрые чаты, призрачный режим, несколько аккаунтов и аккуратный интерфейс.'),
      h('div', { class: 'anon-promo-perks' },
        h('span', { class: 'chip' }, icon('ghost', 14), 'Призрак'),
        h('span', { class: 'chip' }, icon('users', 14), 'Мультиаккаунт'),
        h('span', { class: 'chip' }, icon('shield', 14), 'Приватность')));

    nickSave.onclick = async () => {
      const next = uname.value.trim().replace(/^@/, '');
      if (anon && !anonUnlocked && next !== u.username) {
        toast('Смена ника отключена для MilsAnon. Нажмите «Сменить всё равно», если уверены.');
        return;
      }
      if (anon && anonUnlocked && next !== u.username && !await confirmBox(ANON_WARNING, 'Всё равно сменить', true)) return;
      try { const r = await api('POST', '/auth/username', { username: next }); saveUser(r.user); toast('Ник изменён'); draw(); } catch (e) { toast(e.message); }
    };
    profileSave.onclick = async () => {
      if (anon && !anonUnlocked) {
        toast('Редактирование профиля отключено для MilsAnon. Нажмите «Сменить всё равно», если уверены.');
        return;
      }
      const patch = {
        displayName: name.value.trim() || u.displayName, bio: bio.value.trim() || null, bannerColor: color.value,
        birthday: bday.value || null, gender: gender.value || null, showBirthday: showB.checked, showGender: showG.checked };
      try { saveUser(await api('PATCH', '/profile', patch)); toast('Сохранено'); draw(); } catch (e) { toast(e.message); }
    };

    put(inner, 
      h('h2', {}, 'Мой профиль'),
      h('div', { class: 'card inline', style: 'justify-content:space-between' },
        h('div', {}, h('div', { class: 'muted small' }, 'Баланс'), h('div', { class: 'pname inline balance' }, icon('coin', 26), h('span', {}, state.coins))),
        h('button', { class: 'btn', onclick: () => go('/web/profile/' + u.id) }, 'Как меня видят')),
      h('h3', {}, 'Фото'),
      anon
        ? h('p', { class: 'muted small' }, 'У MilsAnon аватар и баннер создаются автоматически в цветах вашей темы. Включите «Сменить всё равно», чтобы обновить их под текущую тему или акцент.')
        : h('div', { class: 'inline' }, avatar(u.avatarUrl, u.displayName, 72, { color: u.bannerColor }),
          h('label', { class: 'btn' }, 'Загрузить аватар', avInp), h('label', { class: 'btn' }, 'Шапка', bnInp),
          u.avatarUrl ? h('button', { class: 'btn', onclick: async () => { try { saveUser(await api('PATCH', '/profile', { avatarUrl: null })); load(); } catch (e) { toast(e.message); } } }, 'Убрать аватар') : null,
          u.bannerUrl ? h('button', { class: 'btn', onclick: async () => { try { saveUser(await api('PATCH', '/profile', { bannerUrl: null })); load(); } catch (e) { toast(e.message); } } }, 'Убрать шапку') : null),
      !anon && avatars.length ? h('div', { class: 'strip', style: 'margin-top:10px' }, avatars.map(a => {
        const box = h('div', { style: 'position:relative' });
        const img = h('img', { alt: '', style: 'width:72px;height:72px;object-fit:cover;border-radius:12px' });
        mediaUrl(a.url).then(x => { img.src = x; }).catch(() => {});
        box.append(img, h('button', { class: 'btn sm', style: 'position:absolute;right:2px;top:2px;padding:0 6px', title: 'Удалить из истории', onclick: async () => {
          try { saveUser(await api('POST', '/profile/avatars/remove', { url: a.url })); load(); } catch (e) { toast(e.message); }
        } }, icon('close', 14)));
        return box;
      })) : null,
      h('h3', {}, 'Данные'),
      h('div', { class: 'field' }, h('label', {}, 'Имя'), name),
      h('div', { class: 'field' }, h('label', {}, 'О себе (до 200)'), bio),
      promo,
      h('div', { class: 'field' }, h('label', {}, 'Ссылка на профиль'), profileLink),
      h('div', { class: 'field' }, h('label', {}, 'Ник'),
        h('div', { class: 'inline' }, uname, nickSave),
        h('div', { class: 'muted small' }, 'Ник используется в ссылке на профиль.')),
      anonWarn,
      h('div', { class: 'inline' },
        h('div', { class: 'field' }, h('label', {}, 'День рождения'), bday),
        h('div', { class: 'field' }, h('label', {}, 'Пол'), gender),
        h('div', { class: 'field' }, h('label', {}, 'Цвет шапки'), color)),
      h('label', { class: 'switch' }, showB, ' Показывать день рождения'),
      h('label', { class: 'switch' }, showG, ' Показывать пол'),
      h('p', {}, profileSave));
  }

  draw(); load();
  return { destroy() { dead = true; off(); } };
}
