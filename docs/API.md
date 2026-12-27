# FileBrowser Quantum API — контракты для клиента

Источник: `backend/swagger/docs/swagger.json` в [gtsteffaniak/filebrowser](https://github.com/gtsteffaniak/filebrowser) (ветка main, 2026-12-27).
Тестовый инстанс: https://files.vmukha.cc — `/health` открыт, `/swagger/` требует авторизацию. Проверено с API-токеном 2026-12-27: параметры эндпоинтов, которыми пользуется клиент, совпадают со Swagger инстанса.

## Авторизация

- `POST /api/auth/login?username=<u>`, заголовок `X-Password: <urlencoded>`, опционально `X-Secret: <OTP>`. Ответ — JWT строкой.
- Долгоживущие токены: `POST /api/auth/token?name=&days=`, `GET /api/auth/token/list`.
- Передача токена: `Authorization: Bearer <jwt>`, cookie `filebrowser_quantum_jwt` или query `?auth=<jwt>` (для `<img>`/`<video>`).
- `POST /api/auth/renew` — продление сессии.

## Пользователь и источники

- `GET /api/users?username=self` — текущий пользователь; `scopes[]` (`FrontendScope`: name, permissions, quota, scope). `name` — имя источника для параметра `source`.

## Файлы

| Метод | Путь | Параметры | Ответ |
|---|---|---|---|
| GET | `/api/resources` | `source*`, `path*`, `content`, `metadata` | `FileInfo`: name, path, type, size, modified, hasPreview, `folders[]`, `files[]` (`ItemInfo`) |
| GET | `/api/resources/items` | `source*`, `path*`, `only` | облегчённый список |
| GET | `/api/resources/download` | `source*`, `file*`, `inline` | файл, поддерживает Range (206). `inline=true` для видео и аудио даёт 403 |
| GET | `/api/resources/preview` | `source`, `path*`, `size` (small/large) | изображение |
| GET | `/api/resources/preview/text` | `source*`, `path*` | текст |
| POST | `/api/resources/view-token` | `source`, `hash` | `{viewToken, expiresAt}`; только для сессии после входа, API-токену отвечает 403 |
| GET | `/api/resources/view` | `source*`, `file*`, `viewToken*` | файл по view-токену |

## Медиа

- `GET /api/media/stream?source=&file=&viewToken=` — стриминг (нужен view-token, поэтому с API-токеном недоступен). Клиент воспроизводит медиа через `/api/resources/download` без `inline`.
- `GET /api/media/metadata?source=&path=&albumArt=` — `MediaMetadata` (title, artist, duration, codecs…).
- Список дорожек: `GET /api/resources?source=&path=&metadata=true` → `subtitles[]` (`name`, `language`, `title`, `codec`, `embedded`, `index`).
- `GET /api/media/subtitles?source=&path=&name=&embedded=true` — встроенная дорожка в WebVTT. PGS (картинки) не поддерживаются. Внешние файлы отдаются как есть, клиент берёт их через `/api/resources/download`.
- До v2.2.0 встроенные дорожки появляются только при `integrations.media.extractEmbeddedSubtitles: true` в конфиге сервера, с v2.2.0 — всегда. На тестовом инстансе v2.1.1-stable, настройка выключена.

## Поиск

- `GET /api/tools/search?query=&scope=<источник>:<путь>&limit=` (или `sources=` вместо `scope`; `query` не короче 3 символов) — `SearchResult[]`: path, source, type, size, modified, hasPreview.

## Общие ссылки (без входа)

- `GET /public/api/share/info?hash=`
- `GET /public/api/resources?hash=&path=`, `/public/api/resources/download?hash=&file=`, `/public/api/resources/preview?hash=&path=`, `/public/api/media/stream?hash=&file=&viewToken=`.

## Риски

- CORS: `OPTIONS /api/resources` на тестовом инстансе отвечает 405, preflight не поддерживается. В упакованном Tizen-приложении с `<access origin="*">` кросс-доменные запросы обычно разрешены, но это надо проверить на ТВ; в desktop-браузере без прокси запросы с `Authorization` не пройдут.
