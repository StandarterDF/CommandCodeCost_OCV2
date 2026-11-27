// CommandCode Cost — OpenCode V2 TUI plugin.
//
// Adds a collapsible panel to the right sidebar with the CommandCode
// subscription allowance:
//
//   Command Code                             ↻
//   GOAT cycle                 4% used   Renews in 29d
//   █░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
//   $67.22 left of $70.00
//   5-hour window             11% used   Resets in 3h 14m
//   ████░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
//   Weekly                     8% used   Resets in 6d 3h
//   ███░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
//
// The numbers are the same window limits the CommandCode CLI shows in its
// `/usage` overlay: 5-hour and weekly spend caps plus the plan credit pool for
// the current billing cycle. The server half (`index.js`) resolves the API key
// and calls the billing endpoints; this file only asks for the projected view
// over RPC and draws it.
//
// Click the header to collapse, `↻` to refresh. The panel refreshes after a
// successful turn in this session and ticks countdowns locally every 30 s.

import { Plugin } from "@opencode/plugin/tui"
import { For, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { CommandCode } from "./rpc.js"
import {
  BAR_WIDTH,
  barFill,
  formatReset,
  meterPercent,
  meterTone,
  resetLabel,
  unavailable,
  usageSummary,
} from "./usage.js"

const TITLE = "CommandCode: лимиты подписки"
const PANEL_TITLE = "Command Code"
const CLOCK_MS = 30_000
const FILLED = "█"
const TRACK = "░"

const REASONS = {
  "not-authenticated": "Не найден API-ключ CommandCode",
  unauthorized: "Ключ CommandCode недействителен",
  network: "Нет связи с api.commandcode.ai",
  api: "API CommandCode вернул ошибку",
  "no-billing-data": "У аккаунта нет данных об оплате",
}

const INTEGER = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 })

function reasonLabel(reason) {
  if (!reason) return ""
  return REASONS[reason] ?? reason
}

function formatNumber(value) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? INTEGER.format(number) : "0"
  } catch {
    return "0"
  }
}

function formatDate(value) {
  if (!value) return "—"
  try {
    return new Intl.DateTimeFormat("ru-RU", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(value))
  } catch {
    return "—"
  }
}

function renewLabel(resetsAt, now = Date.now()) {
  const value = formatReset(resetsAt, now)
  if (value === "now") return "Renews now"
  if (value === "—") return "Renewal unknown"
  return `Renews in ${value}`
}

async function requestView(context, force) {
  try {
    return await context.client.rpc(CommandCode).usage({ force: force === true })
  } catch {
    return unavailable("network")
  }
}

function detailsMessage(view) {
  const lines = []
  if (!view?.available) {
    lines.push(`Статус: данные недоступны`, `Причина: ${reasonLabel(view?.reason) || "неизвестно"}`, "")
    lines.push(
      "Проверь подключение CommandCode в OpenCode (/connect), переменную",
      "COMMAND_CODE_API_KEY или вход в CommandCode CLI.",
    )
    return lines.join("\n")
  }

  const plan = view.plan
  const cycle = view.cycle
  lines.push(
    `План: ${plan?.name ?? "неизвестен"}${plan?.id ? ` (${plan.id})` : ""}`,
    `Статус подписки: ${view.status ?? "—"}`,
    "",
  )

  if (cycle) {
    lines.push(
      `Цикл: ${meterPercent(cycle)}%`,
      `  Обновление: ${formatDate(cycle.resetsAt)} (${renewLabel(cycle.resetsAt)})`,
      "",
    )
  }

  for (const window of view.windows ?? []) {
    lines.push(
      `${window.label}: ${meterPercent(window)}%`,
      `  Сброс: ${formatDate(window.resetsAt)} (${resetLabel(window.resetsAt)})`,
      "",
    )
  }

  if (view.requests !== null && view.requests !== undefined) {
    lines.push(`Запросов за цикл: ${formatNumber(view.requests)}`, "")
  }
  lines.push(
    `Данные получены: ${formatDate(view.fetchedAt)}`,
    "",
    "Источник: api.commandcode.ai — те же лимиты, что в /usage у CommandCode CLI.",
  )

  return lines.join("\n")
}

async function showDetails(context) {
  const view = await requestView(context, true)
  try {
    const pending = context.ui.dialog.alert({ title: TITLE, message: detailsMessage(view) })
    if (pending && typeof pending.catch === "function") pending.catch(() => undefined)
  } catch {
    // A failed dialog must not break the panel.
  }
}

function toneColor(theme, meter) {
  const tone = meterTone(meter)
  if (tone === "error") return theme.text.feedback.error.base
  if (tone === "warning") return theme.text.feedback.warning.base
  // The healthy state uses the theme accent, not feedback.success: several
  // themes (including `orng`) intentionally map success to blue.
  return theme.text.action?.primary?.$selected ?? theme.hue?.interactive?.["200"] ?? theme.text.base
}

function CommandCodeUsage(props) {
  const context = props.context
  const theme = context.theme
  const [now, setNow] = createSignal(Date.now())
  const [view, setView] = createSignal(undefined)
  const [loading, setLoading] = createSignal(false)
  let disposed = false

  const timer = setInterval(() => setNow(Date.now()), CLOCK_MS)
  onCleanup(() => {
    disposed = true
    clearInterval(timer)
  })

  const load = async (force) => {
    if (loading()) return
    setLoading(true)
    try {
      const next = await requestView(context, force)
      if (disposed) return
      // A transient network failure keeps the last good snapshot on screen;
      // auth/billing errors replace it so the reason is not hidden forever.
      const previous = view()
      if (next?.reason === "network" && previous?.available) return
      setView(next)
    } finally {
      if (!disposed) setLoading(false)
    }
  }

  onMount(() => void load(true))

  const stop = context.data.on?.("session.execution.succeeded", (event) => {
    if (event?.data?.sessionID === props.sessionID) void load(false)
  })
  onCleanup(() => {
    if (typeof stop === "function") stop()
  })

  // Persisted disclosure state, same pattern as GoCost/MCPClassify:
  // undefined means open, false means collapsed.
  const [panel, updatePanel] = context.storage.store("usage", { initial: {} })
  const isOpen = () => panel.open !== false
  const toggle = () => {
    void updatePanel((draft) => {
      draft.open = !isOpen()
    }).catch(() => undefined)
  }

  const planName = () => view()?.plan?.name ?? "Cycle"

  // Percentages only: the API reports the pool in credits, and converting a
  // credit to dollars depends on the model, which made the absolute numbers
  // misleading. Bars and `N% used` are unambiguous.
  const rows = createMemo(() => {
    const current = view()
    if (!current?.available) return []
    const list = []
    if (current.cycle) {
      list.push({
        key: "cycle",
        label: `${planName()} cycle`,
        meter: current.cycle,
        resetsAt: current.cycle.resetsAt,
      })
    }
    for (const window of current.windows ?? []) {
      list.push({
        key: window.key,
        label: window.label,
        meter: window,
        resetsAt: window.resetsAt,
      })
    }
    return list
  })

  const summary = createMemo(() => usageSummary(rows()))
  const visible = () => rows().length > 0

  return (
    <Show when={visible()}>
      <box flexDirection="column" gap={1}>
        <box flexDirection="row" gap={1} minWidth={0}>
          <box flexDirection="row" gap={1} minWidth={0} onMouseDown={toggle}>
            <text fg={theme.text.base} wrapMode="none">
              {isOpen() ? "▼" : "▶"}
            </text>
            <text fg={theme.text.base} wrapMode="none" truncate flexShrink={1} minWidth={0}>
              <b>{PANEL_TITLE}</b>
            </text>
            <Show when={!isOpen()}>
              <text fg={theme.text.muted} wrapMode="none" flexShrink={0}>
                {`(${summary()})`}
              </text>
            </Show>
          </box>
          <box flexGrow={1} />
          <text fg={theme.text.muted} wrapMode="none" onMouseUp={() => void load(true)}>
            {loading() ? "…" : "↻"}
          </text>
        </box>
        <Show when={isOpen()}>
          <For each={rows()}>
            {(row) => {
              const percent = () => meterPercent(row.meter)
              const filled = () => barFill(row.meter, BAR_WIDTH)
              const empty = () => Math.max(0, BAR_WIDTH - filled())
              const tone = () => toneColor(theme, row.meter)
              const reset = () =>
                row.key === "cycle" ? renewLabel(row.resetsAt, now()) : resetLabel(row.resetsAt, now())
              return (
                <box flexDirection="column" minWidth={0}>
                  <box flexDirection="row" gap={1} minWidth={0}>
                    <text fg={theme.text.base} wrapMode="none" truncate flexShrink={1} minWidth={0}>
                      <b>{row.label}</b>
                    </text>
                    <text fg={tone()} wrapMode="none" flexShrink={0}>
                      <b>{`${percent()}% used`}</b>
                    </text>
                    <box flexGrow={1} />
                    <text fg={theme.text.muted} wrapMode="none" flexShrink={0}>
                      {reset()}
                    </text>
                  </box>
                  <text wrapMode="none">
                    <span style={{ fg: tone() }}>{FILLED.repeat(filled())}</span>
                    <span style={{ fg: theme.text.muted }}>{TRACK.repeat(empty())}</span>
                  </text>
                </box>
              )
            }}
          </For>
        </Show>
      </box>
    </Show>
  )
}

export default Plugin.define({
  id: "commandcode.cost",

  setup(context) {
    const unregister = context.ui.slot({
      append: "sidebar.content",
      render: (input) => <CommandCodeUsage context={context} sessionID={input.sessionID} />,
    })

    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [
        {
          id: "commandcode.cost.usage",
          title: TITLE,
          group: "Command Code",
          palette: true,
          slash: { name: "commandcode", aliases: ["cmdc-usage", "ccusage"] },
          run: () => showDetails(context),
        },
      ],
      bindings: ["commandcode.cost.usage"],
    }))

    return () => {
      if (typeof unregister === "function") unregister()
    }
  },
})
