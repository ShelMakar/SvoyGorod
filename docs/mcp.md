# Microsoft Learn MCP

Сервер `microsoft-learn` доступен по адресу `https://learn.microsoft.com/api/mcp`. Задача вызова — найти документацию об отправке GET и POST из PowerShell и чтении JSON-ответов REST API.

## Вызов на снимке

Инструмент `microsoft_docs_search` получил следующий параметр:

```json
{"query":"PowerShell Invoke-RestMethod HTTP GET POST REST API JSON response PSCustomObject Body ContentType ConvertTo-Json Microsoft.PowerShell.Utility"}
```

Первый результат в JSON-ответе назывался `Invoke-RestMethod-Description`. На снимке видны запрос, вызов инструмента и полученный ответ. [Снимок вызова](evidence/mcp-call.png)

## Как использован результат

Затем через `microsoft_docs_fetch` прочитана страница из результата. В ней описаны `-Method Get`, `-Method Post`, передача тела запроса и преобразование JSON в объекты PowerShell. [Руководство из результата поиска для PowerShell 7.6](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/invoke-restmethod?view=powershell-7.6)

При проверке локального API через `Invoke-RestMethod` прочитали значение `.status` из ответа `GET /api/v1/health` и число карточек `.items.Count` из ответа `GET /api/v1/places`. Статус был `ok`, в стартовом каталоге было 91 место. [Инструкция запуска для воспроизведения](../README.md#запуск)
