// Роутер на History API: URL меняется, страница не перезагружается
const routes = [];

export function route(pattern, handler) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ re, keys, handler });
}

export function go(path, replace = false) {
  if (path === location.pathname + location.search) return resolve();
  history[replace ? 'replaceState' : 'pushState'](null, '', path);
  resolve();
}

export function resolve() {
  const p = location.pathname.replace(/\/+$/, '') || '/';
  for (const r of routes) {
    const m = r.re.exec(p);
    if (m) {
      const params = {};
      r.keys.forEach((k, i) => params[k] = decodeURIComponent(m[i + 1]));
      return r.handler({ params, path: p });
    }
  }
  go('/web/dialogs', true);
}

document.addEventListener('click', e => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  e.preventDefault();
  go(a.getAttribute('href'));
});
window.addEventListener('popstate', resolve);
