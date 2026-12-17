# Plateful в VS Code

Чтобы посмотреть и редактировать исходный код, откройте файл [Plateful.code-workspace](../Plateful.code-workspace) в VS Code. Можно также открыть корневую папку проекта через меню **Файл → Открыть папку**.

## Как запустить

1. Установите [Node.js](https://nodejs.org/) версии 22.12 или новее и [Docker Desktop](https://www.docker.com/products/docker-desktop/) с Docker Compose v2. Если установили их только что, перезапустите VS Code.
2. Запустите Docker Desktop и дождитесь готовности Docker.
3. В VS Code нажмите **Ctrl+Shift+B** в Windows или Linux, **⌘+Shift+B** в macOS. Запустится задача «Plateful · Запустить с базой данных». При первом запуске нужен интернет для установки зависимостей и загрузки контейнеров.
4. После появления сообщения «Plateful on port 3000» откройте http://127.0.0.1:3000 в браузере.

Если удобнее использовать терминал VS Code, откройте его в папке с package.json и выполните две команды по очереди.

~~~sh
npm ci
npm run dev
~~~

В Windows PowerShell можно использовать npm.cmd вместо npm.

В Linux x64 или WSL без Docker выполните `npm ci` и `npm run dev:native`. База будет храниться в `.local/postgres/`; для остановки достаточно **Ctrl+C**. Подробности — в [README.md](../README.md#linux--wsl-without-docker).

## Что редактировать

- public/index.html — страница и логотип
- public/styles/base.css и public/styles/app.css — оформление
- src/ui/views.js — экраны, фильтры, список покупок
- src/app.js — обработка действий, сохранение и отмена
- src/domain/planner.js — подбор блюд, поиск и бюджет
- src/services/db.js — Supabase и PostgreSQL
- supabase/schema.sql и supabase/seed.sql — схема и исходные данные

В режиме `npm run dev` изменения автоматически пересобираются. Обновите вкладку браузера после редактирования. Для обычного запуска без наблюдения за файлами используйте `npm run local`.

## Как завершить работу

Остановите задачу через меню «Терминал → Завершить задачу», затем выполните npm stop в терминале проекта. Локальные данные останутся в томе Docker. Сохраните созданный файл .env у себя и не передавайте его другим людям. Подключение к облачному Supabase описано в [SETUP.md](SETUP.md#connect-a-hosted-supabase-project). Обзор структуры — в [README.md](../README.md).
