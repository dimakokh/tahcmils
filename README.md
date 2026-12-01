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

`server.js` также проксирует WebSocket: `/api/ws` → `wss://slimchat.me/ws`.

Проверка сервера:

    /__health

## Структура

    server.js              статика, /api/* и WebSocket-прокси на Node.js
    public/index.html
    public/css/style.css
    public/js/app.js       точка входа, роуты, жизненный цикл страниц
    public/js/router2.js   History API
    public/js/api.js       запросы, refresh токена, blob для /uploads
    public/js/live.js      WebSocket + режим призрака
    public/js/state.js     кэш чатов и сообщений
    public/js/settings.js  настройки в localStorage
    public/js/pages/       login.js, dialogs.js, settings.js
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

## Хостинг

Рекомендуется Node.js-сервер из `server.js`:

    SERVER_PORT=17471 node server.js

Для `/web/*` сервер отдаёт `index.html` как SPA-фолбэк.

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

## Что умеет клиент

- Диалоги: история, ответы, правка, удаление, реакции, закрепы, поиск, переход к цитате.
- Подарки, баланс, опросы, отложенные и исчезающие сообщения, файлы, распознавание.
- Профили, поиск людей и каналов, группы, приглашения, участники.
- Настройки: призрак, тема, акцент, приватность, чёрный список, пароль, устройства.
- Не реализовано: истории, стикерпаки, секретные чаты с E2EE, push.

Маршруты: `/web/dialogs[/:id]`, `/web/search`, `/web/profile/:id`, `/web/me`, `/web/settings`.
