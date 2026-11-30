#!/usr/bin/env bash
# Публикация от вашего имени: коммит берёт автора из ВАШЕГО git config, никаких соавторов и приписок.
set -e
git config user.name  >/dev/null || { echo "Сначала: git config --global user.name 'Ваше имя' && git config --global user.email 'вы@почта'"; exit 1; }
REPO="${1:-tahcmils}"
git init -q -b main
git add .
git commit -q -m "TahcMils: SlimChat client with ghost mode"
gh auth status >/dev/null 2>&1 || gh auth login
gh repo create "$REPO" --public --source=. --push
OWNER=$(gh api user -q .login)
gh api -X POST "repos/$OWNER/$REPO/pages" -f build_type=workflow >/dev/null 2>&1 || true
echo "Готово: https://github.com/$OWNER/$REPO"
echo "Сайт (через 1–2 мин): https://$OWNER.github.io/$REPO/web/dialogs"
