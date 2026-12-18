# Релизы

Релизы полностью автоматические.

1. PR с заголовком в формате Conventional Commits сливается в `main`.
2. [release-please](https://github.com/googleapis/release-please) открывает или обновляет PR «chore(main): release X.Y.Z» с новой версией и CHANGELOG.
3. Когда этот PR сливается, создаётся тег и GitHub Release, а workflow `release.yml` собирает установщики для macOS (universal), Windows и Linux, прикладывает их к релизу вместе с SBOM и подписывает происхождение сборки (SLSA provenance).

## Секреты репозитория

| Секрет                                                                                                                     | Зачем                                                                                | Обязателен                               |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------- |
| `RELEASE_PLEASE_TOKEN`                                                                                                     | Fine-grained PAT (contents, pull requests: write), чтобы на release PR запускался CI | Желателен                                |
| `CODECOV_TOKEN`                                                                                                            | Загрузка покрытия в Codecov                                                          | Нет                                      |
| `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | Подпись и нотаризация для macOS                                                      | Для релиза без предупреждения Gatekeeper |

Без подписи установщики работают, но macOS и Windows показывают предупреждение при первом запуске. Подпись для Windows (Azure Trusted Signing или сертификат OV/EV) добавим отдельной задачей.
