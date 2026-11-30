import { api, auth } from '../api.js?v=15';
import { CONFIG } from '../config.js?v=15';
import { h, bus } from '../utils.js?v=15';
import { icon } from '../icons.js?v=15';

export function mount(root) {
  let username = '', loginToken = null;
  const err = h('div', { class: 'err' });
  const box = h('div', { class: 'login-card' });
  root.append(h('div', { class: 'login-wrap' }, box));

  const finish = s => {
    auth.set({ accessToken: s.accessToken, refreshToken: s.refreshToken, deviceId: s.deviceId, user: s.user });
    bus.emit('login');
  };
  const run = async fn => { err.textContent = ''; try { await fn(); } catch (e) { err.textContent = e.message + (e.retryAfter ? ` (подождите ${e.retryAfter} с)` : ''); } };

  function field(label, type, onSubmit, opts = {}) {
    const inp = h('input', { type, placeholder: label, autocomplete: 'off', ...opts });
    const btn = h('button', { class: 'btn primary', onclick: () => run(() => onSubmit(inp.value.trim())) }, 'Далее');
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') btn.click(); });
    return [inp, btn];
  }
  const apiBox = () => { const i = h('input', { value: CONFIG.API, placeholder: '/api или https://….workers.dev', onchange: e => { CONFIG.API = e.target.value || ''; } });
    return h('details', { class: 'muted small' }, h('summary', {}, 'Настройки сервера (API)'), i, h('div', {}, 'Сейчас: ' + CONFIG.API)); };
  function render(...kids) { box.replaceChildren(h('div', { class: 'logo inline' }, icon('ghost', 28), 'TahcMils'), ...kids, err, apiBox()); box.querySelector('input')?.focus(); }

  const stepName = () => render(h('p', { class: 'muted' }, 'Неофициальный клиент SlimChat'),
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
