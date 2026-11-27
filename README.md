# OpenCode_CommandCodeCost

> TUI-плагин для OpenCode V2: показывает в правой панели сессии **проценты
> лимитов подписки CommandCode** — 5-часовое окно, неделю и текущий
> billing-цикл — с полосами и обратным отсчётом.

```
Command Code                             ↻
GOAT cycle                 4% used   Renews in 29d
█░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
5-hour window             11% used   Resets in 3h 14m
████░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
Weekly                     8% used   Resets in 6d 3h
███░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
```

## Описание

CommandCode — это подписка на coding-агента и провайдер моделей. У неё есть
лимиты, которые сам CommandCode CLI показывает командой `/usage`:

- **5-hour window** — сколько кредитов потрачено за скользящие 5 часов;
- **Weekly** — недельное окно;
- **цикл** — расход кредитов плана до даты продления.

Плагин показывает **только проценты**, без сумм. Это сделано намеренно:
CommandCode считает лимиты в кредитах, а не в долларах, и ценность кредита
зависит от модели. На GOAT пул — 70 кредитов; на DeepSeek V4.1 Flash это $100
использования, на GLM-5.2 — $70, на других моделях — свои значения. Любая
одна сумма вроде `$70` или `$100` была бы неверной для части моделей, поэтому
панель ограничивается процентами.

Плагин переносит эти же проценты в правую панель OpenCode V2. Данные берутся
из тех же публичных (alpha) эндпоинтов, что вызывает CLI:

```
GET https://api.commandcode.ai/alpha/whoami
GET https://api.commandcode.ai/alpha/billing/credits?orgId=...
GET https://api.commandcode.ai/alpha/billing/subscriptions?orgId=...
GET https://api.commandcode.ai/alpha/usage/summary?orgId=...&since=...
```

Ключ API нигде не сохраняется и не логируется. Серверная часть плагина берёт
его из активного подключения `commandcode` в OpenCode — того же, которым
пользуется провайдер. Если подключения нет, используются:

1. `options.apiKey` в конфиге плагина;
2. переменные окружения `COMMAND_CODE_API_KEY`, `COMMANDCODE_API_KEY`,
   `CMD_API_KEY`;
3. `~/.commandcode/auth.json` (вход в CommandCode CLI).

Ключ уходит только на `api.commandcode.ai`.

## Что показывает панель

- **Строка плана** (`GOAT cycle`) — процент израсходованных кредитов цикла и
  дата продления.
- **5-hour window** — процент от 5-часового лимита и время сброса.
- **Weekly** — процент от недельного лимита и время сброса.

Суммы в долларах и остаток кредитов намеренно не выводятся: в CommandCode
кредиты не равны долларам, а их ценность зависит от выбранной модели.

Цвет полосы: акцент темы до 74 %, `warning` с 75 %, `error` с 90 % или когда
окно превышено (`exceeded`). `feedback.success` не используется: в некоторых
темах он синий.

Заголовок `Command Code` сворачивает блок по клику (`▼` / `▶`), состояние
сохраняется в `context.storage`. В свёрнутом виде видна сводка по циклу:
`(cycle 4%)`. Клик по `↻` обновляет данные принудительно.

Обновление:

- при открытии панели (`force`, мимо кэша);
- после успешного хода в текущей сессии;
- по клику на `↻`;
- обратный отсчёт пересчитывается локально каждые 30 секунд.

Серверный кэш — 30 секунд (`options.cacheMs`), чтобы частые перерисовки TUI не
долбили API.

## Команда

`/commandcode` (алиасы `/cmdc-usage`, `/ccusage`) открывает диалог с
расшифровкой: план, статус подписки, проценты по циклу и обоим окнам, даты
сброса, число запросов за цикл и время получения данных. Сумм в диалоге тоже
нет — только проценты. Команда работает, даже когда панель скрыта, и
показывает причину, если данные недоступны.

## Требования

- OpenCode **V2** (проверено на **2.4.2**), поддержка RPC-плагинов и
  `context.client.rpc`.
- Node.js **18+** — только для юнит-тестов (OpenCode уже включает Node.js).
- Сборка не нужна: TUI-часть (`tui.tsx`) компилирует сам OpenCode.

## Структура

```
CommandCodeCost_OCV2/
├── opencode.json          # пустой проектный конфиг (только $schema)
├── install.bat            # установка в глобальный каталог OpenCode (Windows)
├── plugin/
│   ├── index.js           # серверный плагин: ключ, RPC, кэш
│   ├── api.js             # HTTP-клиент billing API (тестируется отдельно)
│   ├── usage.js           # чистая логика процентов и полос (тестируется отдельно)
│   ├── key.js             # извлечение ключа из credential value (тестируется отдельно)
│   ├── rpc.js             # RPC-контракт `commandcode-cost.usage`
│   ├── tui.tsx            # TUI-плагин: панель в сайдбаре + команда
│   └── package.json       # "type": "module", exports ".", "./tui", "./rpc"
├── tmp/
│   ├── test-usage.mjs     # node tmp/test-usage.mjs
│   ├── test-api.mjs       # node tmp/test-api.mjs
│   └── test-key.mjs       # node tmp/test-key.mjs
├── README.md
├── CHANGES.md
├── AGENTS.md
└── LICENSE                # MIT
```

## Как считается процент

### Окна (5-hour, Weekly)

API отдаёт `used` и `cap` в кредитах. Процент:

```
percent = clamp(used / cap * 100, 0, 100)
```

Для отображения округляется: 11.31 % → `11% used`. Если `exceeded === true`,
полоса красная, а процент не превышает 100.

### Цикл

Как в CLI: если подписка `active` и план известен, в пул входит **полный**
месячный лимит плана, даже когда остаток уже меньше:

```
pool    = max(plan.monthlyCredits, monthlyRemaining) + purchasedCredits + freeCredits
spent   = pool - (monthlyRemaining + purchasedCredits + freeCredits)
percent = spent / pool * 100
```

Без активного плана пул равен `остаток + totalCost` из `/alpha/usage/summary`.

Лимиты планов (кредиты за цикл): Go 10, GOAT 70, Pro 30 (v1 — 80),
Provider 15, Max 150, Ultra 300, Teams Pro 40. Неизвестный план просто не
добавляет месячный лимит — остаются фактические числа API.

Абсолютные суммы не показываются: один и тот же пул кредитов даёт разное
количество долларов на разных моделях, поэтому проценты — единственная
корректная общая метрика. Долларовый эквивалент смотри в `/usage` у
CommandCode CLI или в Studio.

## Установка

### Вариант 1. Автоматически, силами нейросети (рекомендуется)

Скопируй промт и отправь его OpenCode:

```text
Установи мне плагин OpenCode V2 CommandCodeCost из репозитория
https://github.com/StandarterDF/CommandCodeCost_OCV2 (замени URL на свой форк,
если он у тебя другой).

Что нужно сделать:
1. Определи каталог глобального конфига OpenCode:
   - Windows: %USERPROFILE%\.config\opencode  (или %XDG_CONFIG_HOME%\opencode)
   - Linux/macOS: ~/.config/opencode  (или $XDG_CONFIG_HOME/opencode)
   Каталог глобальных плагинов — <config>/plugins/.
2. Скопируй файлы из папки plugin/ репозитория (index.js, api.js, usage.js,
   key.js, rpc.js, tui.tsx, package.json) в <config>/plugins/commandcode-cost/.
   Каталог plugins/<имя> подхватывается автоматически; cli.json и opencode.json
   править не нужно.
3. Перезапусти сервис: opencode service restart. Затем попроси меня заново
   открыть OpenCode (TUI подхватывает плагин при запуске).
4. Проверь, что нет ошибок плагина commandcode.cost в
   ~/.local/share/opencode/log/opencode.log. В правой панели должен появиться
   блок "Command Code" с процентами 5-hour window, Weekly и кредитами цикла.
   Если панели нет — проверь, что подключение commandcode активно, и покажи
   причину из диалога /commandcode.

Действуй автономно. В конце кратко отчитайся: что установил, какие файлы
изменил.
```

### Вариант 2. Вручную (Windows)

Из корня репозитория:

```bat
install.bat
```

Скрипт скопирует файлы в `%USERPROFILE%\.config\opencode\plugins\commandcode-cost\`
(или `<XDG_CONFIG_HOME>\opencode\plugins\commandcode-cost\`).

### Вариант 3. Вручную (Linux / macOS)

```bash
mkdir -p ~/.config/opencode/plugins/commandcode-cost
cp plugin/index.js plugin/api.js plugin/usage.js plugin/key.js plugin/rpc.js \
  plugin/tui.tsx plugin/package.json \
  ~/.config/opencode/plugins/commandcode-cost/
```

После установки перезапусти сервис и заново открой OpenCode:

```bash
opencode service restart
```

`cli.json` и `opencode.json` менять не нужно — каталог `plugins/<имя>`
загружается автоматически.

## Настройка

Плагин работает без настроек. При необходимости его можно объявить объектом в
`opencode.json`/`cli.json` и передать опции:

```jsonc
{
  "plugins": [
    {
      "package": "./plugins/commandcode-cost",
      "options": {
        "apiKey": "user_...",        // если не хочешь брать ключ из подключения
        "cacheMs": 30000,            // серверный кэш
        "baseUrl": "https://api.commandcode.ai"
      }
    }
  ]
}
```

`baseUrl` полезен для локального прокси или staging
(`https://staging-api.commandcode.ai`). `apiKey` в конфиге — обычный секрет:
не коммить его в git.

## Проверка

```bash
node tmp/test-usage.mjs
node tmp/test-api.mjs
node tmp/test-key.mjs
```

Ожидаемый вывод:

```
usage.js: ok
api.js: ok
key.js: ok
```

Синтаксическая проверка модулей:

```bash
node --check plugin/usage.js
node --check plugin/api.js
node --check plugin/key.js
node --check plugin/index.js
node --check plugin/rpc.js
```

Проверка в TUI:

1. Открой CommandCode-сессию или просто открой боковую панель.
2. В правой панели появится `Command Code` с тремя полосами: цикл, 5-hour,
   Weekly. Проценты должны совпадать с `/usage` у CommandCode CLI.
3. Сверни блок кликом по заголовку — рядом останется `(cycle N%)`.
4. Нажми `↻` — проценты обновятся.
5. Выполни `/commandcode` — откроется диалог с деталями и причиной, если данных
   нет.

Проверка ошибок:

```powershell
Select-String -Path "$env:USERPROFILE\.local\share\opencode\log\opencode.log" -Pattern "commandcode" | Select-Object -Last 20
```

## Ограничения

- API CommandCode помечен как **alpha** и не документирован. Если эндпоинты
  переименуют, панель перестанет обновляться; команда `/commandcode` покажет
  причину. Код `api.js` в этом случае нужно обновить.
- Проценты — это лимиты **CommandCode**, а не расход OpenCode. Стоимость
  отдельных сообщений OpenCode показывает сам.
- Для аккаунта без подписки (нет billing data) панель скрыта.
- Панель не различает несколько аккаунтов: используется активное подключение
  `commandcode` (или ключ из опций/окружения/CLI).
- `tui.tsx` компилирует сам OpenCode; отдельного шага сборки нет.

## Удаление

1. Удали каталог `<config>/plugins/commandcode-cost/`.
2. Перезапусти сервис: `opencode service restart` и заново открой OpenCode.

## Ссылки

- [CommandCode CLI reference](https://commandcode.ai/docs/reference/cli)
- [CommandCode: Usage Limits](https://commandcode.ai/docs/resources/usage-limits)
- [OpenCode V2 — плагины](https://opencode.ai/docs/build/plugins)
- [OpenCode V2 — RPC плагинов](https://opencode.ai/docs/build/plugins/rpc)
- [OpenCode V2 — TUI-плагины](https://opencode.ai/docs/build/plugins/cli)

## Лицензия

MIT — см. [LICENSE](LICENSE).
