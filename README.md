# TahcMils 👻 — альтернативный клиент SlimChat

Документация API SlimChat: https://slimchat.me/api/

API по умолчанию: `https://tahcmils.wisp.uno/api`

## Запуск

Нужен Node.js 18+.

    npm start

Сервер раздаёт `public/` и проксирует `/api/*` на `https://slimchat.me/*`.

Переменные окружения:

    SERVER_PORT   порт, по умолчанию 17471
    PORT          резервный порт, если SERVER_PORT не задан
    TARGET        upstream, по умолчанию https://slimchat.me
    PUBLIC_DIR    папка статики, по умолчанию ./public
    MAIL_BASE     upstream 22.do для MilsAnon, по умолчанию https://22.do

`server.js` также проксирует WebSocket: `/api/ws` → `wss://slimchat.me/ws`.

Проверка сервера:

    /__health

## Структура

    server.js              статика, /api/* и WebSocket-прокси на Node.js
    public/index.html
    public/css/style.css
    public/js/app.js       точка входа, роуты, жизненный цикл страниц
    public/js/router2.js   History API
    public/js/accounts.js  сохранённые сессии и переключение аккаунтов
    public/js/api.js       запросы, refresh токена, blob для /uploads
    public/js/anon.js      MilsAnon: генерация ника, прокси 22.do, предупреждение
    public/js/live.js      WebSocket + режим призрака
    public/js/state.js     кэш чатов и сообщений
    public/js/settings.js  настройки в localStorage
    public/js/pages/       login.js, anon.js, dialogs.js, settings.js
    public/api/index.php   старый PHP-прокси для обычного хостинга
    public/.htaccess       Apache: /api → PHP, /web/* → index.html

## Режим призрака

Переключатель 👻 в списке чатов или в `/web/settings`.

- WebSocket не открывается, аккаунт не показывается «в сети».
- Прочтение и «печатает» не отправляются.
- Обновление идёт опросом: `GET /chats` и последние 50 сообщений открытого чата.
- Интервал настраивается от 10 до 300 секунд.

## Шпион

- Удалённые сообщения хранятся локально в браузере отдельно от кэша чата.
- По умолчанию удаление берётся из локальной копии или из события сервера.
- Фоновый опрос неоткрытых чатов выключен.
- Фоновая синхронизация, интервал, сохранение медиа и снимок перед удалением включаются отдельно.

## Несколько аккаунтов

- Кнопка с аватаром в левом меню открывает список сохранённых сессий.
- Аккаунты хранятся только в этом браузере; переключение мгновенное и перезагружает данные.
- Один и тот же аккаунт можно добавить несколько раз: каждый вход создаёт отдельную сессию.
- «Выйти» завершает текущую сессию и переключает на следующую, если она есть.
- Настройки сервера (API) сохраняются отдельно для каждой сессии.

## Регистрация

- На экране входа есть кнопка «Создать аккаунт».
- Шаги: почта → код из письма → имя, необязательный ник и код приглашения.
- После создания показывается код восстановления. Он показывается один раз; новый можно выпустить в настройках.
- Новый аккаунт сразу добавляется в список сессий.

## MilsAnon

- Страница `/anon` (и `/web/anon`) создаёт анонимный аккаунт на публичной временной почте 22.do.
- Шаги: создать ящик → запросить код SlimChat → приложение само читает 6-значный код из 22.do → аккаунт создан.
- Код — 6-значный второй фактор; он нужен всегда. Почта 22.do публичная и живёт 24 часа: код может увидеть любой, а после потери ящика вход по коду невозможен.
- Аккаунт получает имя `MilsAnon`, сгенерированный ник и ghost-аватар в интерфейсе.
- Если в профиле виден MilsAnon, TahcMils предупреждает перед сменой ника.
- Для 22.do нужен обновлённый Node-прокси `server.js`: браузер не может обращаться к 22.do напрямую из-за CORS. Адрес 22.do можно переопределить через `MAIL_BASE`.
- `server.js` обращается к 22.do через `curl` из `PATH`, потому что обычный Node `fetch` Cloudflare блокирует. Установите `curl`, если его нет в системе.
- 22.do может блокировать IP через Cloudflare. В этом случае `/anon` покажет ошибку прокси; запустите `server.js` на обычном домашнем IP или используйте доступный официальный API 22.do.

## Хостинг

Рекомендуется Node.js-сервер из `server.js`:

    SERVER_PORT=17471 node server.js

Для `/web/*` сервер отдаёт `index.html` как SPA-фолбэк.

`GET /__health` возвращает `{"ok":true,"port":…,"target":…,"commit":"<sha>","features":["anonop"]}` — по `commit` и `features` видно, какая версия `server.js` реально запущена.

### Автообновление на хостинге

Если панель умеет запускать shell-команду, перед стартом можно подтягивать свежий код с GitHub:

    cd /home/container; git config --global --add safe.directory /home/container 2>/dev/null; if [ -d .git ]; then git fetch origin main --quiet || true; L=$(git rev-parse HEAD 2>/dev/null); R=$(git rev-parse origin/main 2>/dev/null); if [ -n "$L" ] && [ -n "$R" ] && [ "$L" != "$R" ]; then git reset --hard origin/main || true; fi; echo "git: $(git log -1 --oneline 2>&1)"; else echo "git: no repo, syncing"; rm -rf /tmp/tahc-src; git clone --depth 1 https://github.com/dimakokh/tahcmils.git /tmp/tahc-src && cp -f /tmp/tahc-src/server.js . && cp -rf /tmp/tahc-src/public . && cp -rf /tmp/tahc-src/.git .; fi; if [ -d .git ]; then git rev-parse --short HEAD > .build 2>/dev/null; fi; exec /usr/local/bin/node /home/container/server.js

`exec` обязателен, иначе панель посчитает контейнер завершённым. Зависимостей у проекта нет, поэтому `npm install` не нужен.

Можно раздавать только `public/` на статическом хостинге, но тогда API всё равно нужен прокси, потому что у slimchat.me нет CORS.

## Cloudflare

Cloudflare Worker и Cloudflare Pages не рекомендую.

Их защита может душить и блокировать IP-адреса пользователей, ломать WebSocket и добавлять лишние ограничения. Для нормальной работы используйте собственный Node.js-прокси `server.js`.

Файлы `proxy/worker.js`, `worker/index.js` и `wrangler.toml` оставлены только для совместимости.

## GitHub Pages

    ./publish.sh tahcmils

Сайт: https://<ник>.github.io/tahcmils/

GitHub Pages раздаёт только статику. API должен указывать на рабочий прокси, например:

    https://tahcmils.wisp.uno/api

Прокси `https://tahcmils.wisp.uno/api` должен работать на обновлённом `server.js` из этого репозитория: `POST /x?anonop=new` и `POST /x?anonop=read`. Внутренние имена операций специально не `mk`/`rd`: nginx на wisp.uno отдаёт `405` именно на эти два значения, а на любые другие пропускает запрос в Node. Старые `/anon/mk`, `/anon/rd`, `/anon/mailbox`, `/anon/code`, `/anon/inbox` и `/anon/otp` тоже поддерживаются, но снаружи они недоступны из-за того же nginx. Без рабочего прокси страница `/anon` на GitHub Pages покажет ошибку.

## Что умеет клиент

- Диалоги: история, ответы, правка, удаление, реакции, закрепы, поиск, переход к цитате.
- Подарки, баланс, опросы, отложенные и исчезающие сообщения, файлы, распознавание.
- Профили, поиск людей и каналов, группы, приглашения, участники.
- Несколько аккаунтов: сохранённые сессии, быстрое переключение, повторное добавление того же аккаунта.
- Регистрация по почте с кодом из письма и показом кода восстановления.
- Настройки: призрак, тема, акцент, приватность, чёрный список, пароль, устройства.
- Не реализовано: истории, стикерпаки, секретные чаты с E2EE, push.

Маршруты: `/web/dialogs[/:id]`, `/web/search`, `/web/profile/:id`, `/web/me`, `/web/settings`.
