import { api, auth } from '../api.js?v=43';
import { CONFIG } from '../config.js?v=43';
import { h, bus } from '../utils.js?v=43';
import { icon } from '../icons.js?v=43';
import { endAddAccount, isAddMode } from '../accounts.js?v=43';
import { go, url } from '../router2.js?v=43';

export function mount(root) {
  let username = '', loginToken = null;
  if (!auth.data && isAddMode()) endAddAccount();
  const adding = !!auth.data || isAddMode();
  const err = h('div', { class: 'err' });
  const box = h('div', { class: 'login-card' });
  root.append(h('div', { class: 'login-wrap' }, box));

  const finish = s => {
    const wasSignedIn = !!auth.data;
    endAddAccount();
    auth.set({ accessToken: s.accessToken, refreshToken: s.refreshToken, deviceId: s.deviceId, user: s.user });
    // Добавление второй сессии: полная перезагрузка, чтобы не осталось
    // состояния, сокетов и blob-ссылок предыдущего аккаунта.
    if (wasSignedIn) { location.replace(url('/web/dialogs')); return; }
    bus.emit('login');
  };
  const cancel = () => { endAddAccount(); go('/web/dialogs', true); };
  const run = async fn => { err.textContent = ''; try { await fn(); } catch (e) { err.textContent = e.message + (e.retryAfter ? ` (подождите ${e.retryAfter} с)` : ''); } };

  function field(label, type, onSubmit, opts = {}) {
    const inp = h('input', { type, placeholder: label, autocomplete: 'off', ...opts });
    const btn = h('button', { class: 'btn primary', onclick: () => run(() => onSubmit(inp.value.trim())) }, 'Далее');
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') btn.click(); });
    return [inp, btn];
  }
  const apiBox = () => { const i = h('input', { value: CONFIG.API, placeholder: '/api или https://….workers.dev', onchange: e => { CONFIG.API = e.target.value || ''; } });
    return h('details', { class: 'muted small' }, h('summary', {}, 'Настройки сервера (API)'), i, h('div', {}, 'Сейчас: ' + CONFIG.API)); };
  function render(...kids) {
    box.replaceChildren(
      h('div', { class: 'logo inline' }, icon('ghost', 28), 'TahcMils'),
      adding ? h('p', { class: 'muted small', style: 'margin:0' }, 'Новая сессия появится в списке аккаунтов') : null,
      ...kids, err, apiBox(),
      adding ? h('button', { class: 'btn', onclick: cancel }, icon('back', 18), 'Назад к аккаунту') : null);
    box.querySelector('input')?.focus();
  }

  const stepName = () => render(h('p', { class: 'muted' }, adding ? 'Вход в дополнительный аккаунт' : 'Неофициальный клиент SlimChat'),
    ...field('Ник или почта', 'text', async v => {
      username = v;
      const r = await api('POST', '/auth/login/request-code', { username });
      r.sent ? stepCode(r.email) : stepPassword(false);
    }));

  const stepCode = mail => render(h('p', { class: 'muted' }, `Код отправлен на ${mail || 'почту'}`),
    ...field('Код из письма', 'text', async v => {
      const r = await api('POST', '/auth/login/confirm-code', { username, code: v, platform: CONFIG.PLATFORM });
      if (r.accessToken) return finish(r);
      loginToken = r.loginToken; stepPassword(true);
    }, { inputmode: 'numeric' }));

  const stepPassword = withToken => render(h('p', { class: 'muted' }, 'Пароль (6 цифр)'),
    ...field('Пароль', 'password', async v => {
      const body = { username, password: v, platform: CONFIG.PLATFORM };
      if (withToken) body.loginToken = loginToken;
      finish(await api('POST', '/auth/login', body));
    }, { inputmode: 'numeric', maxlength: 6 }));

  stepName();
  return { destroy() {} };
}
