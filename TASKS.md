# Tizen-клиент для FileBrowser Quantum — задачи

- [ ] 1. Установить Tizen Studio 8.0, TV Extensions и Certificate Extension, создать сертификат.
- [ ] 2. Включить Developer Mode на ТВ (Smart Hub → Apps → 12345, IP ПК), подключить через Device Manager (порт 26101).
- [x] 3. Контракты API сняты из swagger.json исходников → `docs/API.md` (на инстансе Swagger закрыт авторизацией).
- [x] 4. Каркас: vanilla JS без сборки, `config.xml` с разрешением на интернет и `tv.inputdevice`, экраны, D-pad-навигация.
- [~] 5. Экран подключения: URL, API-токен или логин/пароль (`/api/auth/login`), проверка `/health`, загрузка источников. OTP — TODO.
- [~] 6. API-клиент по реальным контрактам (`js/api.js`), Bearer + `?auth=` для медиа. Проверка CORS на ТВ, renew токена — TODO.
- [~] 7. Навигация по папкам списком (есть, берётся первый источник); выбор источника, сетка — TODO.
- [ ] 8. Превью изображений, видео и аудио через `resources/download` (URL готовы: `Api.previewUrl`, `Api.playUrl`; Range проверен на сервере); проверить AVPlay и HTML5 video.
- [ ] 9. Поиск `/api/search` и экранная клавиатура.
- [~] 10. Кнопки пульта: Back, Enter, стрелки (есть); медиа-клавиши зарегистрированы, обработка — TODO.
- [ ] 11. Просмотр общих ссылок через `/public/api`.
- [~] 12. Настройки в localStorage (один сервер есть); несколько серверов — TODO.
- [ ] 13. Тесты на эмуляторе и реальном ТВ, проверка памяти.
- [ ] 14. Собрать `.wgt`, подписать, установить.

## Структура каркаса

- `config.xml` — манифест Tizen (профиль tv-samsung, required_version 6.0).
- `index.html`, `css/app.css` — разметка 1920×1080.
- `js/storage.js` — настройки, `js/api.js` — API-клиент, `js/nav.js` — фокус/пульт, `js/app.js` — экраны и логика.
- `icons/icon.png` — временная иконка-заглушка.

## Запуск

Импортировать папку в Tizen Studio как Web-проект (или `tizen build-web && tizen package -t wgt -s <профиль>`), затем `tizen install -n FileBrowserQuantum.wgt -t <ТВ>`.
Для отладки в браузере достаточно открыть `index.html` (Back = Esc).
