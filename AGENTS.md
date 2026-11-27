# AGENTS.md — архитектура OpenCode_CommandCodeCost

## Назначение

Плагин OpenCode V2, который показывает в правой панели сессии лимиты
подписки **CommandCode**: 5-часовое окно, неделю и кредиты текущего
billing-цикла. Проценты, полосы и обратный отсчёт — те же числа, что в
`/usage` у CommandCode CLI.

В отличие от GoCost, здесь не нужно оценивать стоимость по каталогу: OpenCode
сам считает `session.cost` для моделей CommandCode. Задача плагина — только
subscription allowance, которого в OpenCode нет.

## Ключевое ограничение платформы

TUI-плагин не имеет надёжного доступа к файловой системе и хранилищу
креденшелов. Поэтому HTTP и ключ вынесены в **серверную часть**, а TUI получает
готовый view через **RPC** (`/api/rpc/{rpcID}/{method}`). Это официальный путь
OpenCode V2 для методов между плагинами.

Серверный контекст даёт `ctx.integration.connection.active("commandcode")` и
`ctx.integration.connection.resolve(connection)` — это активное подключение
провайдера, тот же ключ, которым OpenCode ходит в CommandCode.

## Файлы

| Файл | Роль |
|---|---|
| `plugin/index.js` | Серверный плагин. `setup(ctx)` резолвит ключ, регистрирует RPC, держит кэш. |
| `plugin/api.js` | HTTP-клиент billing API: `fetchUsage`, `requestJson`, `authHeaders`, `DEFAULT_BASE_URL`. Без импортов OpenCode, тестируется Node. |
| `plugin/usage.js` | Чистая логика: `planInfo`, `percentOf`, `meterPercent`, `meterTone`, `barFill`, `formatReset`, `resetLabel`, `projectUsage`, `usageSummary`, `unavailable`, `BAR_WIDTH`. |
| `plugin/key.js` | `extractApiKey(value)` — разворачивает credential value (`{type:"key",key}`, строка, `{value:{token}}`). |
| `plugin/rpc.js` | `Rpc.define({ id: "commandcode-cost", methods: { usage: { input } } })`. Общий контракт сервера и TUI. |
| `plugin/tui.tsx` | TUI-плагин: слот `sidebar.content`, панель, команда `/commandcode`. |
| `plugin/package.json` | `"type": "module"`, `main`, `exports` (`.`, `./tui`, `./rpc`). |
| `opencode.json` | Проектный конфиг (только `$schema`). |
| `install.bat` | Копирует `plugin/` в глобальный каталог плагинов (Windows), учитывает `XDG_CONFIG_HOME`. |
| `tmp/test-usage.mjs` | Юнит-тесты процентов, планов и проекции (`node tmp/test-usage.mjs`). |
| `tmp/test-api.mjs` | Юнит-тесты HTTP-клиента на моке `fetch` (`node tmp/test-api.mjs`). |
| `tmp/test-key.mjs` | Юнит-тесты извлечения ключа (`node tmp/test-key.mjs`). |
| `README.md` | Описание, установка, формула, проверка, ограничения. |
| `CHANGES.md` | История версий. |
| `AGENTS.md` | Этот файл. |
| `LICENSE` | MIT. |

## Точка входа

Сервер:

```js
export default {
  id: "commandcode.cost",
  async setup(ctx) {
    const registration = await ctx.rpc.register(CommandCode, { usage })
    return () => registration?.dispose?.()
  },
}
```

TUI:

```tsx
export default Plugin.define({
  id: "commandcode.cost",
  setup(context) {
    const unregister = context.ui.slot({
      append: "sidebar.content",
      render: (input) => <CommandCodeUsage context={context} sessionID={input.sessionID} />,
    })
    context.keymap.layer(() => ({ commands: [{ id: "commandcode.cost.usage", slash: { name: "commandcode" } }] }))
    return () => unregister?.()
  },
})
```

OpenCode загружает `./tui` из каталога плагина (`tui.tsx`). Серверная часть —
`main`/`"."` → `index.js`, RPC-контракт — `./rpc` → `rpc.js`.

## Поток данных

1. TUI монтирует панель и вызывает `context.client.rpc(CommandCode).usage({ force })`.
2. RPC-метод `usage` в `index.js`:
   - `resolveApiKey(ctx)` — по приоритету: `options.apiKey`, env
     (`COMMAND_CODE_API_KEY`, `COMMANDCODE_API_KEY`, `CMD_API_KEY`), активное
     подключение `commandcode`, `~/.commandcode/auth.json`;
   - если ключа нет — `unavailable("not-authenticated")`;
   - если кэш свеж (`cacheMs`, по умолчанию 30 с) и `force !== true` — вернуть
     кэш;
   - иначе `fetchUsage({ apiKey, baseUrl, now })` и обновить кэш.
3. `fetchUsage` (`api.js`):
   - `GET /alpha/whoami` → `org.id`;
   - параллельно `GET /alpha/billing/credits` и
     `GET /alpha/billing/subscriptions` (с `orgId`, если он есть);
   - `GET /alpha/usage/summary?since=currentPeriodStart` — только для
     `totalCount`/`totalCost`;
   - ошибки не бросаются: `401/403` → `unauthorized`, сеть → `network`,
     остальное → `api`; при живых данных возвращается частичный view.
4. `projectUsage` (`usage.js`) собирает стабильную форму:
   `{ available, reason, plan, status, cycle, windows, requests, fetchedAt }`.
5. TUI хранит view в сигнале, строит строки (`cycle` + окна) и рисует панель.
   Клик по заголовку сворачивает (`context.storage.store("usage")`), `↻`
   вызывает `usage({ force: true })`, `session.execution.succeeded` для этой
   сессии — `usage({ force: false })` (серверный кэш).
6. `setInterval` каждые 30 с обновляет только `now()` для обратного отсчёта;
   проценты приходят из view.

## Формула

### Окна

```
percent = clamp(used / cap * 100, 0, 100)
```

`used`/`cap` — кредиты из `windowLimits.fiveHour|weekly`. Для отображения
округляется (`meterPercent`). `exceeded === true` → `limited` и красный тон.

### Цикл

Копия логики CLI `projectUsageView`:

```
totalRemaining = monthlyCredits + purchasedCredits + freeCredits
pool = (active && plan && credits)
  ? max(plan.monthlyCredits, monthlyCredits) + purchasedCredits + freeCredits
  : totalRemaining + summary.totalCost
spent = pool - totalRemaining
percent = clamp(spent / pool * 100, 0, 100)
```

`plan.monthlyCredits` берётся из `PLAN_CREDITS` (Go 10, GOAT 70, Pro 30,
Pro v1 80, Provider 15, Max 150, Ultra 300, Teams Pro 40) и задан в **кредитах**,
не в долларах.

### Только проценты

Панель и диалог намеренно не показывают суммы в долларах и остаток кредитов.
CommandCode считает лимиты в кредитах, а их долларовая ценность зависит от
модели: на GOAT 70 кредитов дают $100 на DeepSeek V4.1 Flash, но $70 на
GLM-5.2. Одна фиксированная сумма была бы неверной для части моделей, поэтому
`projectUsage` хранит `spent`/`remaining`/`total` как кредиты для расчёта
процента, а UI выводит только `N% used`. Долларовый эквивалент доступен в
`/usage` у CommandCode CLI и в Studio.

## Условия показа

- Панель видна, когда `available === true` и есть хотя бы одна строка
  (`cycle` или окно).
- Нет ключа/billing data → `available: false`; панель скрыта, команда
  `/commandcode` показывает причину.
- Сетевая ошибка при уже показанном view не стирает снимок (TUI сохраняет
  прошлый view); `unauthorized`/`api` заменяют его.
- Окно без `cap > 0` пропускается.
- Цикл показывается только когда есть `credits` (иначе неизвестен остаток).

## Константы

| Константа | Значение | Смысл |
|---|---|---|
| `DEFAULT_BASE_URL` (`api.js`) | `https://api.commandcode.ai` | Prod API. |
| `DEFAULT_TIMEOUT_MS` (`api.js`) | `8_000` | Таймаут одного запроса. |
| `CACHE_MS` (`index.js`) | `30_000` | Серверный кэш view. |
| `KEY_ENV` (`index.js`) | 3 имени | Переменные окружения с ключом. |
| `BAR_WIDTH` (`usage.js`) | `36` | Ширина полосы в колонках. |
| `CLOCK_MS` (`tui.tsx`) | `30_000` | Период локального пересчёта. |
| `PANEL_TITLE` (`tui.tsx`) | `"Command Code"` | Заголовок панели. |

## Внешние зависимости

Нет. TUI импортирует `@opencode/plugin/tui` и `solid-js`; сервер —
`@opencode/plugin/rpc`; их резолвит рантайм OpenCode. `api.js`, `usage.js` и
`key.js` не импортируют ничего. Сеть — только `api.commandcode.ai`.

## Архитектурные ограничения

- API CommandCode — **alpha** и без публичной документации. При переименовании
  эндпоинтов нужно править `api.js`; панель деградирует до причины ошибки.
- Ключ берётся из активного подключения `commandcode`; при нескольких
  аккаунтах выбор не даётся. Явный `options.apiKey` переопределяет всё.
- RPC завязан на `ctx.rpc.register` и `context.client.rpc` (OpenCode 2.4.x).
  Если API переименуют, TUI не получит view.
- `projectUsage` повторяет поведение CLI на момент 2.4.2/CommandCode GOAT;
  при изменении формулы лимитов обновить `usage.js`.
- Панель не показывает стоимость отдельной сессии — это делает OpenCode.
- `tui.tsx` проверяется рантаймом OpenCode; esbuild-шага в репозитории нет.
