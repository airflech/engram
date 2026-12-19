# engram

[![CI](https://github.com/airflech/engram/actions/workflows/ci.yml/badge.svg)](https://github.com/airflech/engram/actions/workflows/ci.yml)
[![CodeQL](https://github.com/airflech/engram/actions/workflows/codeql.yml/badge.svg)](https://github.com/airflech/engram/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Тренажёр памяти для любого учебного материала. Вместо перечитывания конспекта вы отвечаете на упражнения, а приложение напоминает о каждом из них ровно тогда, когда вы начинаете его забывать.

> Статус: ранняя разработка (этап 0 из 9). План — в [docs/PLAN.md](docs/PLAN.md).

## Что умеет (план v1.0)

- **Десять типов упражнений**: карточки, пропуски в тексте, выбор ответа, ввод с клавиатуры, упорядочивание, сопоставление, классификация, подписи на схемах, объяснение своими словами.
- **Интервальные повторения** на алгоритме [FSRS](https://github.com/open-spaced-repetition/fsrs-rs).
- **Темы любой вложенности**, теги и сохранённые подборки; режим подготовки к экзамену к заданной дате.
- **Импорт упражнений, созданных ИИ**: шаблон промпта и открытый формат пакета; а также CSV и колоды Anki ([подробнее](docs/import.md)).
- **Статистика**: что вы забываете, сколько повторять завтра, как растёт запоминание.
- **Русский и английский интерфейс**, палитра команд (⌘K / Ctrl+K), ежедневные резервные копии и подписанные автообновления.
- Работает без интернета, все данные хранятся локально в SQLite.

## Установка

Скачайте установщик для своей системы со страницы [Releases](https://github.com/airflech/engram/releases):

| Система                           | Файл                           |
| --------------------------------- | ------------------------------ |
| macOS 11+ (Intel и Apple Silicon) | `.dmg`                         |
| Windows 10+                       | `.msi` или `-setup.exe`        |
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
pnpm tauri build        # установщик для текущей ОС
```

### Структура

```
crates/engram-core     доменная логика: упражнения, проверка ответов (без IO)
crates/engram-storage  SQLite: миграции и репозитории
src-tauri              десктоп-оболочка: команды для UI, установщики
ui                     интерфейс на React + TypeScript
docs                   план, архитектурные решения (ADR), релизы
```

Подробнее — в [CONTRIBUTING.md](CONTRIBUTING.md).

## Лицензия

[MIT](LICENSE)
