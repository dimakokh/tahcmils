# TahcMils 👻 — альтернативный клиент SlimChat

> Официальная документация API SlimChat: https://slimchat.me/api/ (маршруты без префикса `/api`; в этом клиенте `/api` — локальный прокси).

## Запуск (Node 18+, без зависимостей)
    npm start            # http://localhost:3000/web/dialogs

Сервер раздаёт `public/` и проксирует `/api/*` → `https://slimchat.me/*`
(у SlimChat нет CORS, напрямую из браузера API не работает).

## Структура
    server.js              статика + прокси + SPA-фолбэк на /web/*
    public/index.html
    public/css/style.css
    public/js/app.js       точка входа, роуты, жизненный цикл страниц
    public/js/router.js    History API (URL меняется, перезагрузки нет)
    public/js/api.js       запросы, refresh токена (single-flight), blob для /uploads
    public/js/live.js      WebSocket + режим призрака (опрос)
    public/js/state.js     кэш чатов/сообщений
    public/js/settings.js  настройки (localStorage)
    public/js/pages/       login.js, dialogs.js, settings.js
    public/api/index.php   PHP-прокси для обычного хостинга (gd.rf и т.п.)
    public/.htaccess       Apache: /api → PHP, /web/* → index.html

## Хостинг без Node (tahcmils.gd.rf)
Залейте содержимое `public/` в корень сайта (вместе с `.htaccess`). Нужен PHP с cURL.

## Режим призрака
Переключатель 👻 в списке чатов или в /web/settings.
- WebSocket не открывается → нет «в сети»
- не шлётся прочтение (`POST /read`) и «печатает»
- обновление опросом: `GET /chats` + последние 50 сообщений открытого чата каждые 30 с (0.5 мин, настраивается 10–300 с)

## Без PHP и без своего сервера
Фронтенд — чистая статика (HTML/CSS/JS), его можно положить на любой статический хостинг
(Cloudflare Pages, Netlify, GitHub Pages, Apache). Для /web/* нужен фолбэк на index.html:
`.htaccess` (Apache), `_redirects` (Cloudflare Pages/Netlify) или копия index.html как 404.html (GitHub Pages).

Проблема одна: у slimchat.me нет CORS, браузер блокирует запросы с чужого домена. Варианты:
1. Cloudflare Worker — `proxy/worker.js` (бесплатно, JS). Адрес воркера вписать на экране входа → «Настройки сервера».
2. Упаковать в Electron/Tauri/Capacitor (Android) или расширение браузера — там CORS нет, API = `https://slimchat.me`.
3. Node (`server.js`) или PHP (`public/api/index.php`) — как раньше.
Открытие index.html как файла (file://) не поможет — CORS блокирует и там.

## Деплой на Cloudflare одной командой (wrangler)
    npx wrangler login
    npx wrangler deploy
Worker (`worker/index.js`) отдаёт `public/` и проксирует `/api/*` на slimchat.me. Получится https://tahcmils.<аккаунт>.workers.dev/web/dialogs.
Не загружайте корень проекта через drag-and-drop загрузчик Pages — он принимает только готовую статику (содержимое `public/`).

## Фронтенд на другом домене + полный воркер
`worker/index.js` отдаёт CORS, поэтому в «Настройки сервера (API)» можно вписать
`https://<воркер>.workers.dev/api` (именно с `/api` на конце). Для отдельного `proxy/worker.js` — без `/api`.

## Что умеет клиент (v2, минималистичный интерфейс)
- Диалоги: история, ответы, правка, удаление, реакции, закрепы, поиск по сообщениям, переход к цитате, дни-разделители
- Подарки эмодзи (🍿🦊🍉🐢🎉⚽🎂🐉🐄🐝🦛), баланс 🪙 в левой панели, продажа/скрытие полученных подарков
- Опросы (создание и голосование), отложенные сообщения, исчезающие, «без звука», файлы, распознавание голосовых и картинок
- Профили: просмотр (шапка, значки, подарки, фото, общие группы, контакты, блок), редактор (имя, о себе, дата, пол, цвет шапки, аватар, ник)
- Поиск людей и каналов, создание группы, вступление по ссылке, инфо о группе и участники
- Настройки: призрак, тема и акцент, приватность, чёрный список, пароль, код восстановления, устройства
- Не реализовано: истории, стикерпаки, секретные чаты (E2EE), push
Маршруты: /web/dialogs[/:id], /web/search, /web/profile/:id, /web/me, /web/settings

## Публикация на GitHub Pages
    ./publish.sh tahcmils      # нужны git и GitHub CLI (gh)
Сайт: https://<ник>.github.io/tahcmils/web/dialogs

## GitHub
    git init && git add . && git commit -m "TahcMils" && git branch -M main
    gh repo create tahcmils --public --source=. --push      # или git remote add origin … && git push -u origin main
Автодеплой: добавьте секрет `CLOUDFLARE_API_TOKEN` в Settings → Secrets → Actions, дальше каждый push в main публикует воркер.
