# Microsoft Learn MCP

Сервер `microsoft-learn` доступен по адресу `https://learn.microsoft.com/api/mcp`. Задача вызова — найти документацию об отправке GET и POST из PowerShell и чтении JSON-ответов REST API.

## Вызов на снимке

Инструмент `microsoft_docs_search` получил следующий параметр:

```json
{"query":"PowerShell Invoke-RestMethod HTTP GET POST REST API JSON response PSCustomObject Body ContentType ConvertTo-Json Microsoft.PowerShell.Utility"}
```

В JSON-ответе первый результат назывался `Invoke-RestMethod-Description` и вёл на руководство для PowerShell 7.6. Это вызов, раскрытый на [снимке](../mcp-call.png).

## Как использован результат

Затем через `microsoft_docs_fetch` прочитана страница из результата. В ней описаны `-Method Get`, `-Method Post`, передача тела запроса и автоматическое преобразование JSON в объекты PowerShell. [Руководство из результата поиска](https://learn.microsoft.com/powershell/module/microsoft.powershell.utility/invoke-restmethod?view=powershell-7.6)

При отдельной проверке локального API из Windows PowerShell 5.1 запрос к `/api/v1/health` вернул `status: ok`, а `/api/v1/places` — 91 карточку. Это подтвердило, что к полям результата можно обратиться напрямую. Для [обычного запуска](../README.md#запуск) PowerShell не требуется. [Руководство для Windows PowerShell 5.1](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/invoke-restmethod?view=powershell-5.1)
