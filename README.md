# HIYA RP

Локальний/статичний портал ролі HIYA для Roblox RP-сервера.

## Локальний запуск

```powershell
npm start
```

Сайт доступний за адресою http://127.0.0.1:4173.

## Ролі та дані

- `players.json` — гравці та їхня роль.
- `roles.json` — назви ролей і дозволи.
- `licenses.json` — ліцензії гравців, додаються вручну.
- `vehicles.json` — каталог і зареєстровані автомобілі Emergency Hamburg.

Щоб змінити роль вручну, оновіть поле `role` у записі гравця в `players.json`:

```json
{
  "roblox": "PlayerName",
  "displayName": "Ім’я Прізвище",
  "rpAge": 18,
  "role": "npu",
  "createdAt": "2026-12-14"
}
```

Допустимі ролі: `citizen`, `npu`, `sbu`, `admin`.
При наступному завантаженні сторінки дані гравця і навігація синхронізуються з `players.json`.

## GitHub Pages

Workflow `.github/workflows/pages.yml` публікує корінь репозиторію у GitHub Pages після push у гілку `main`.
