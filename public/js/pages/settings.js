import { api, auth, logout } from '../api.js';
import { settings, saveSettings } from '../settings.js';
import { h, fmtTime, toast } from '../utils.js';
import { avatar, modal } from '../ui.js';
import { go } from '../router2.js';

const WHO = [['everybody', 'Все'], ['contacts', 'Контакты'], ['nobody', 'Никто']];
const PRIV = [['lastSeen', 'Время визита'], ['photo', 'Фото профиля'], ['bio', 'О себе'], ['messages', 'Кто может писать'], ['groupInvites', 'Приглашения в группы'], ['phone', 'Телефон']];

export function mount(root) {
  const devices = h('div', {}, 'Загрузка…'), privBox = h('div', {}, 'Загрузка…'), blocked = h('div', { class: 'list' });

  const ghost = h('input', { type: 'checkbox', checked: settings.ghost, onchange: e => saveSettings({ ghost: e.target.checked }) });
  const poll = h('input', { type: 'number', min: 10, max: 300, value: settings.pollSec, style: 'width:90px', onchange: e => saveSettings({ pollSec: Math.min(300, Math.max(10, +e.target.value || 30)) }) });
  const theme = h('select', { onchange: e => saveSettings({ theme: e.target.value }) }, [['auto', 'Системная'], ['light', 'Светлая'], ['dark', 'Тёмная']].map(([v, t]) => h('option', { value: v, selected: settings.theme === v }, t)));
  const accent = h('input', { type: 'color', value: settings.accent, onchange: e => saveSettings({ accent: e.target.value }) });
  const api_ = h('input', { class: 'full', value: localStorage.getItem('tm_api') || '/api', onchange: e => { localStorage.setItem('tm_api', e.target.value.trim() || '/api'); toast('Адрес API сохранён'); } });

  function passwordModal() {
    const hasPw = auth.data.user.hasPassword;
    const cur = h('input', { type: 'password', inputmode: 'numeric', maxlength: 6, placeholder: 'Текущий пароль' });
    const nw = h('input', { type: 'password', inputmode: 'numeric', maxlength: 6, placeholder: 'Новый пароль (6 цифр)' });
    const ok = h('button', { class: 'btn primary', onclick: async () => {
      try {
        await api('POST', '/auth/password/change', hasPw ? { currentPassword: cur.value, newPassword: nw.value } : { newPassword: nw.value });
        auth.set({ ...auth.data, user: { ...auth.data.user, hasPassword: true } }); md.close(); toast('Пароль сохранён');
      } catch (e) { toast(e.message); }
    } }, 'Сохранить');
    const rm = hasPw ? h('button', { class: 'btn danger', onclick: async () => {
      try { await api('POST', '/auth/password/remove', { password: cur.value }); auth.set({ ...auth.data, user: { ...auth.data.user, hasPassword: false } }); md.close(); toast('Пароль убран'); } catch (e) { toast(e.message); }
    } }, 'Убрать') : null;
    const md = modal(hasPw ? 'Смена пароля' : 'Установить пароль', h('div', { class: 'list', style: 'gap:8px' }, hasPw ? cur : null, nw,
      h('div', { class: 'muted small' }, 'Другие устройства выйдут из аккаунта.')), [rm, ok]);
  }

  async function loadBlocked() {
    try {
      const r = await api('GET', '/blocked');
      blocked.replaceChildren(...(r.users.length ? r.users.map(u => h('div', { class: 'li' }, avatar(u.avatarUrl, u.displayName, 36), h('div', { class: 'grow' }, h('div', { class: 't' }, u.displayName), h('div', { class: 's' }, '@' + u.username)),
        h('button', { class: 'btn sm', onclick: async () => { try { await api('DELETE', '/blocked/' + u.id); loadBlocked(); } catch (e) { toast(e.message); } } }, 'Разблокировать'))) : [h('div', { class: 'muted' }, 'Никого')]));
    } catch (e) { blocked.textContent = e.message; }
  }

  root.append(h('div', { class: 'page' }, h('div', { class: 'page-in' },
    h('h2', {}, 'Настройки'),
    h('h3', {}, '👻 Режим призрака'),
    h('div', { class: 'card' },
      h('label', { class: 'switch' }, ghost, ' Включить'),
      h('ul', { class: 'muted small' },
        h('li', {}, 'WebSocket не открывается — вас нет «в сети»'),
        h('li', {}, 'прочтение, «печатает» и просмотры не отправляются'),
        h('li', {}, 'сообщения подтягиваются опросом')),
      h('div', { class: 'inline' }, 'Обновление раз в', poll, 'сек (30 = 0.5 мин)'),
      h('p', { class: 'muted small' }, 'Сервер всё равно видит обращения устройства: «последний визит» в списке сеансов может обновляться.')),
    h('h3', {}, 'Оформление'),
    h('div', { class: 'inline' }, theme, accent),
    h('h3', {}, 'Приватность аккаунта'), privBox,
    h('h3', {}, 'Заблокированные'), blocked,
    h('h3', {}, 'Безопасность'),
    h('div', { class: 'inline' },
      h('button', { class: 'btn', onclick: passwordModal }, auth.data.user.hasPassword ? 'Сменить пароль' : 'Установить пароль'),
      h('button', { class: 'btn', onclick: async () => { try { const r = await api('POST', '/auth/recovery-code'); modal('Код восстановления', h('div', {}, h('p', { class: 'pname' }, r.recoveryCode), h('p', { class: 'muted' }, 'Сохраните его: показывается один раз, старый код больше не работает.'))); } catch (e) { toast(e.message); } } }, 'Новый код восстановления')),
    h('h3', {}, 'Устройства'), devices,
    h('div', { class: 'inline', style: 'margin-top:8px' }, h('button', { class: 'btn', onclick: async () => { try { await api('DELETE', '/auth/devices'); toast('Остальные сеансы завершены'); loadDevices(); } catch (e) { toast(e.message); } } }, 'Завершить остальные')),
    h('h3', {}, 'Сервер'), api_, h('div', { class: 'muted small' }, 'Адрес API (прокси). По умолчанию /api; для отдельного воркера: https://…workers.dev/api'),
    h('p', {}, h('button', { class: 'btn danger', onclick: () => logout() }, 'Выйти')))));

  async function loadDevices() {
    try {
      const r = await api('GET', '/auth/devices');
      devices.replaceChildren(...r.devices.map(d => h('div', { class: 'dev' }, h('span', {}, `${d.platform || '?'} · ${fmtTime(d.lastSeenAt)}${d.isCurrent ? ' · это устройство' : ''}`),
        d.isCurrent ? null : h('button', { class: 'btn sm', onclick: async () => { try { await api('DELETE', '/auth/devices/' + d.id); loadDevices(); } catch (e) { toast(e.message); } } }, 'Завершить'))));
    } catch (e) { devices.textContent = e.message; }
  }
  async function loadPrivacy() {
    try {
      const p = (await api('GET', '/privacy')).privacy;
      privBox.replaceChildren(...PRIV.map(([k, label]) => h('div', { class: 'dev' }, h('span', {}, label),
        h('select', { onchange: async e => { try { await api('PATCH', '/privacy', { [k]: e.target.value }); toast('Сохранено'); } catch (er) { toast(er.message); } } },
          WHO.map(([v, t]) => h('option', { value: v, selected: p[k] === v }, t))))));
    } catch (e) { privBox.textContent = e.message; }
  }
  loadDevices(); loadPrivacy(); loadBlocked();
  return { destroy() {} };
}
