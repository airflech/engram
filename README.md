# Engram

[![CI](https://github.com/airflech/engram/actions/workflows/ci.yml/badge.svg)](https://github.com/airflech/engram/actions/workflows/ci.yml)
[![CodeQL](https://github.com/airflech/engram/actions/workflows/codeql.yml/badge.svg)](https://github.com/airflech/engram/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Тренажёр памяти для любого учебного материала. Вместо перечитывания конспекта вы отвечаете на упражнения, а приложение напоминает о каждом из них ровно тогда, когда вы начинаете его забывать.

[Сайт](https://airflech.github.io/engram/) · [демо в браузере](https://airflech.github.io/engram/demo/) · [руководство](docs/guide.md) · [English guide](docs/guide.en.md)

## Что умеет

- **Десять типов упражнений**: карточки, пропуски в тексте, выбор ответа, ввод с клавиатуры, упорядочивание, сопоставление, классификация, подписи на схемах, объяснение своими словами.
- **Интервальные повторения** на алгоритме [FSRS](https://github.com/open-spaced-repetition/fsrs-rs).
- **Темы любой вложенности** и теги; повторение всей темы перед экзаменом и работа над ошибками.
- **Упражнения от любой ИИ-модели** прямо в приложении: Claude, ChatGPT, Gemini, OpenRouter, DeepSeek, Ollama и другие, со своим ключом или локально.
- **Подключение ИИ-программ по MCP**: Claude видит, что вы забываете, и добавляет упражнения; доступ выключен, пока вы его не разрешите ([подробнее](docs/guide.md#подключить-ии-программу)).
- **Импорт упражнений, созданных ИИ**: шаблон промпта и открытый формат пакета; а также CSV и колоды Anki ([подробнее](docs/import.md)).
- **Статистика и цель на день**: серия занятий, что вернётся на повторение, насколько прочно запомнено.
- **Русский и английский интерфейс**, палитра команд (⌘K / Ctrl+K), ежедневные резервные копии и подписанные автообновления.
- Работает без интернета, все данные хранятся локально в SQLite.

## Установка

Пошаговая инструкция для каждой системы, в том числе первый запуск неподписанной сборки, — в [руководстве](docs/guide.md).

Скачайте установщик для своей системы со страницы [Releases](https://github.com/airflech/engram/releases):

| Система                           | Файл                           |
| --------------------------------- | ------------------------------ |
| macOS 11+ (Intel и Apple Silicon) | `.dmg`                         |
| Windows 10+                       | `-setup.exe`                   |
| Linux                             | `.deb`, `.rpm` или `.AppImage` |

## Разработка

Нужны [Rust](https://rustup.rs) (stable), Node.js 22+, [pnpm](https://pnpm.io) и [системные зависимости Tauri](https://v2.tauri.app/start/prerequisites/).

```bash
pnpm install
pnpm lefthook install   # git-хуки: формат и Conventional Commits
pnpm tauri dev          # запуск приложения с горячей перезагрузкой
```

Проверки, которые запускает CI:

```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm lint && pnpm typecheck && pnpm test
pnpm bundle             # установщик для текущей ОС, без подписи обновлений
```

### Структура

```
crates/engram-core     доменная логика: упражнения, проверка ответов (без IO)
crates/engram-ai       запросы к ИИ-моделям: Claude и сервисы, совместимые с OpenAI
crates/engram-mcp      MCP-сервер: доступ ИИ-программ к библиотеке
crates/engram-storage  SQLite: миграции и репозитории
src-tauri              десктоп-оболочка: команды для UI, установщики
ui                     интерфейс на React + TypeScript
docs                   план, архитектурные решения (ADR), релизы
```

Подробнее — в [CONTRIBUTING.md](CONTRIBUTING.md).

## Лицензия

[MIT](LICENSE)
