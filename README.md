# TahcMils 👻 — альтернативный клиент SlimChat

> **SlimChat API Documentation:** https://slimchat.me/api/  
> **SlimChat Website:** https://slimchat.me/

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
    MAIL_BASE     upstream mail.tm для MilsAnon, по умолчанию https://api.mail.tm
    MAIL_RELAY    опциональный CORS-релей (Cloudflare Worker) для mail.tm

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
    public/js/anon-assets.js PNG-аватар и баннер MilsAnon (Canvas), загрузка в SlimChat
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

## Каналы и комментарии

- У постов канала под сообщением есть кнопка «Комментарии»; то же есть в меню сообщения.
- В окне показываются до 100 комментариев (старые первыми), можно оставить новый.
- API: `GET/POST /chats/:chatId/messages/:messageId/comments`.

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

- Страница `/anon` (и `/web/anon`) создаёт анонимный аккаунт на публичной временной почте mail.tm.
- Шаги: создать ящик → запросить код SlimChat → приложение само читает 6-значный код из mail.tm → аккаунт создан.
- Код — 6-значный второй фактор; он нужен всегда. Почта mail.tm публичная и живёт 24 часа: код может увидеть любой, а после потери ящика вход по коду невозможен.
- SlimChat может ответить на запрос кода кодом 200 и `{"retryAfter":60}` — это значит, что письмо не отправлено из-за лимита. Клиент показывает это как кулдаун и не опрашивает пустой ящик.
- Аккаунт получает имя `MilsAnon`, сгенерированный ник, аватар и баннер. PNG генерируются прямо в браузере (Canvas) и загружаются в SlimChat через `/profile/avatar` и `/profile/banner`, поэтому их видно со всех клиентов, а не только в TahcMils.
- Цвет аватара и баннера строится прямо из акцентного цвета настроек; тема лишь меняет светлые и тёмные остановки градиента. При смене темы или акцента PNG пересоздаются и загружаются заново автоматически.
- «Анонимные аватарки» включены по умолчанию, но только для аккаунтов MilsAnon: обычным аккаунтам PNG не генерируются и не загружаются. Состояние хранится в cookie `tm_anon_avatars`; выключить можно галочкой в профиле.
- «Сменить всё равно» в профиле сохраняется в cookie `tm_anon_edit`: включили один раз — редактирование имени и данных остаётся доступным после перезагрузки.
- Если в профиле виден MilsAnon, TahcMils предупреждает перед сменой ника.
- `server.js` использует почтовый сервис `mail.tm` (API на `https://api.mail.tm`). Браузер не может обращаться к нему напрямую — нет CORS для сторонних origin. Запросы идут через `server.js` (прокси на Node.js).
- Опционально: можно развернуть Cloudflare Worker `proxy/mail-relay-worker.js` как отдельный CORS-прокси для mail.tm и указать его через `MAIL_RELAY=https://ваш-воркер.workers.dev`. Тогда `server.js` будет ходить на mail.tm через воркер, а не напрямую.
- 22.do больше не используется (блокировал IP хостингов через Cloudflare).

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

### Cloudflare Worker для mail.tm (опционально)

Если `server.js` не может достучаться до `api.mail.tm` (блокировка IP/Cloudflare), можно развернуть отдельный Worker как CORS-прокси:

    cd proxy
    npm i -g wrangler
    wrangler deploy mail-relay-worker.js --name mail-relay

Или через Dashboard: Workers → Create Service → вставить код из `proxy/mail-relay-worker.js`.

Полученный URL (например `https://mail-relay.username.workers.dev`) прописать в `server.js` через переменную окружения:

    MAIL_RELAY=https://mail-relay.username.workers.dev node server.js

Worker просто добавляет CORS и пересылает запросы на `https://api.mail.tm`. Это решает проблему, когда IP хостинга `server.js` заблокирован на mail.tm, а IP Cloudflare Workers — нет.


## GitHub Pages

    ./publish.sh tahcmils

Сайт: https://<ник>.github.io/tahcmils/

GitHub Pages раздаёт только статику. По умолчанию клиент использует три прокси:

    https://tahcmils.wispbyte.app/api   (основной)
    https://tahcmils.wispbyte.org/api   (резерв)
    https://tahcmils.wisp.uno/api       (резерв)

Адреса и автоматическое переключение настраиваются в «Настройки → Сервер»; резервные серверы включены по умолчанию. Если Wispbyte отвечает страницей «Web server isn't running» с кодом 200, клиент считает такой ответ недоступностью и переходит к следующему адресу. `/anon` использует тот же список адресов и переключается на резерв при ошибках почтового прокси `502/503/504`, а не только при сетевой ошибке или `405`.

Прокси `https://tahcmils.wispbyte.app/api` должен работать на обновлённом `server.js` из этого репозитория. Клиент по умолчанию делает `GET /x?c=<base64>&_=<nonce>`, внутри base64 лежит `{ "op": "new" | "read", "body": {…} }`. GET выбран потому, что ingress Wispbyte нестабильно отдаёт `405` на `POST /api/x` с некоторыми телами (nginx, без CORS-заголовков), а GET-запросы проходят стабильно. `POST /x` с телом `{"c":"<base64>"}` остался как резервный вариант: клиент пробует его автоматически, если GET не сработал. Query-варианты `?anonop=…`, `/api/anon/*` и заголовок `X-Anon-Op` остались в `server.js` только для отладки. Без рабочего прокси страница `/anon` на GitHub Pages покажет ошибку.

## Что умеет клиент

- Диалоги: история, ответы, правка, удаление, реакции, закрепы, поиск, переход к цитате.
- Подарки, баланс, опросы, отложенные и исчезающие сообщения, файлы, распознавание.
- Профили, поиск людей и каналов, группы, приглашения, участники.
- Несколько аккаунтов: сохранённые сессии, быстрое переключение, повторное добавление того же аккаунта.
- Регистрация по почте с кодом из письма и показом кода восстановления.
- Настройки: призрак, тема, акцент, приватность, чёрный список, пароль, устройства.
- Не реализовано: истории, стикерпаки, секретные чаты с E2EE, push.

Маршруты: `/web/dialogs[/:id]`, `/web/search`, `/web/profile/:id`, `/web/me`, `/web/settings`.
