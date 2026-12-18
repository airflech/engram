# Как участвовать

## Правила

1. **Каждое изменение — через pull request** в `main`. Прямые пуши запрещены.
2. **Заголовок PR — в формате [Conventional Commits](https://www.conventionalcommits.org/ru/)**: `feat(review): add cloze exercises`, `fix(storage): ...`. PR сливаются через squash, заголовок становится коммитом, а по коммитам автоматически собираются версия и CHANGELOG.
3. **Новая функциональность приходит вместе с тестами.** CI не пропустит падение покрытия ниже 85% для Rust и 80% для UI.
4. **Логика — в `crates/`, не в `src-tauri`.** Оболочка только передаёт вызовы из UI в ядро.
5. **Схема БД меняется только новой миграцией** в `crates/engram-storage/migrations/`. Уже выпущенные миграции не редактируются.
6. Существенные архитектурные решения фиксируются в `docs/adr/`.

## Типы коммитов

| Тип                                                        | Когда                   | Версия |
| ---------------------------------------------------------- | ----------------------- | ------ |
| `feat`                                                     | новая возможность       | minor  |
| `fix`                                                      | исправление ошибки      | patch  |
| `feat!` / `BREAKING CHANGE:`                               | несовместимое изменение | major  |
| `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore` | остальное               | —      |

## Локальные проверки

```bash
cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm lint && pnpm typecheck && pnpm test
```
