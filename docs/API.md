# FileBrowser Quantum API — контракты для клиента

Источник: `backend/swagger/docs/swagger.json` в [gtsteffaniak/filebrowser](https://github.com/gtsteffaniak/filebrowser) (ветка main, 2026-12-27).
Проверено с API-токеном 2026-12-27 на FileBrowser Quantum 2.1.1-stable: параметры эндпоинтов, которыми пользуется клиент, совпадают со Swagger сервера. `/health` открыт, `/swagger/` требует авторизацию.

## Авторизация

- `POST /api/auth/login?username=<u>`, заголовок `X-Password: <urlencoded>`, опционально `X-Secret: <OTP>`. Ответ — JWT строкой.
- Долгоживущие токены: `POST /api/auth/token?name=&days=`, `GET /api/auth/token/list`.
- Передача токена: `Authorization: Bearer <jwt>`, cookie `filebrowser_quantum_jwt` или query `?auth=<jwt>` (для `<img>`/`<video>`).
- `POST /api/auth/renew` — продление сессии. Клиент его пока не использует, как и `X-Secret`.
- Срок входа по паролю: `auth.tokenExpirationHours` в конфигурации сервера, по умолчанию 2 часа.

## Пользователь и источники

- `GET /api/users?username=self` — текущий пользователь; `scopes[]` (`FrontendScope`: name, permissions, quota, scope). `name` — имя источника для параметра `source`.

## Файлы

| Метод | Путь | Параметры | Ответ |
|---|---|---|---|
| GET | `/api/resources` | `source*`, `path*`, `content`, `metadata` | `FileInfo`: name, path, type, size, modified, hasPreview, `folders[]`, `files[]` (`ItemInfo`) |
| GET | `/api/resources/items` | `source*`, `path*`, `only` | облегчённый список |
| GET | `/api/resources/download` | `source*`, `file*`, `inline` | файл, поддерживает Range (206). `inline=true` для видео и аудио даёт 403 |
| GET | `/api/resources/preview` | `source`, `path*`, `size`: small (256), large (640), xlarge (1024), original (HEIC и RAW) | изображение |
| GET | `/api/resources/preview/text` | `source*`, `path*` | текст |
| POST | `/api/resources/view-token` | `source`, `hash` | `{viewToken, expiresAt}`; только для сессии после входа, API-токену отвечает 403 |
| GET | `/api/resources/view` | `source*`, `file*`, `viewToken*` | файл по view-токену |

## Медиа

- `GET /api/media/stream?source=&file=&viewToken=` — стриминг (нужен view-token, поэтому с API-токеном недоступен). Клиент воспроизводит медиа через `/api/resources/download` без `inline`.
- `GET /api/media/metadata?source=&path=&albumArt=` — `MediaMetadata` (title, artist, duration, codecs…).
- Список дорожек: `GET /api/resources?source=&path=&metadata=true` → `subtitles[]` (`name`, `language`, `title`, `codec`, `embedded`, `index`).
- `GET /api/media/subtitles?source=&path=&name=&embedded=true` — встроенная дорожка в WebVTT. PGS (картинки) не поддерживаются. Внешние файлы отдаются как есть, клиент берёт их через `/api/resources/download`.
- До v2.2.0 встроенные дорожки появляются только при `integrations.media.extractEmbeddedSubtitles: true` в конфиге сервера, с v2.2.0 — всегда.

## Поиск

В `js/api.js` запрос есть, экрана поиска пока нет.

- `GET /api/tools/search?query=&scope=<источник>:<путь>&limit=` (или `sources=` вместо `scope`; `query` не короче 3 символов) — `SearchResult[]`: path, source, type, size, modified, hasPreview.

## Общие ссылки (без входа)

- `GET /public/api/share/info?hash=`
- `GET /public/api/resources?hash=&path=`, `/public/api/resources/download?hash=&file=`, `/public/api/resources/preview?hash=&path=`, `/public/api/media/stream?hash=&file=&viewToken=`.

## CORS и токен в адресе

- `OPTIONS /api/resources` отвечает 405, preflight не поддерживается. В приложении на телевизоре это не мешает: `<access origin="*">` разрешает запросы, проверено на Tizen 5.5 и 10. В браузере на компьютере нужен прокси.
- Адрес с `?auth=` может попасть в журналы сервера и прокси.
