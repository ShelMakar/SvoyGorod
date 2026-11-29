# Microsoft Learn MCP в проверке запуска

**Вопрос.** Как Windows PowerShell 5.1 обрабатывает JSON-ответ `Invoke-RestMethod` и какие параметры подходят для проверки локального REST API?

29 ноября 2026 года в Codex выполнены поиск `microsoft_docs_search` и чтение документа `microsoft_docs_fetch` на сервере `microsoft-learn`. Запрос чтения получил страницу об `Invoke-RestMethod` для PowerShell 5.1. Описание подтверждает преобразование JSON в объекты PowerShell. В синтаксисе указаны `-UseBasicParsing` и `-TimeoutSec`. [Документ, возвращённый MCP](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/invoke-restmethod?view=powershell-5.1)

В [README](../../README.md#локальный-запуск-с-postgresql-на-d) результат использован для проверки `.status` и `.items.Count` без отдельного разбора JSON. В T6 команды вернули `ok` и `8`.

## Снимок для сдачи

Снимок интерфейса Codex остаётся добавить. В разговоре T6 раскройте вызов `microsoft-learn / microsoft_docs_fetch` с параметром:

```json
{"url":"https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/invoke-restmethod?view=powershell-5.1"}
```

На одном снимке должны читаться название вызова, URL запроса и ответ `# Invoke-RestMethod`. В ответе покажите блок `Description` про JSON и `[pscustomobject]`. Сохраните снимок как `docs/t6/evidence/microsoft-learn.png` перед публикацией.
