// Usage helpers for the CommandCode sidebar panel.
//
// CommandCode CLI reads the account allowance from
// `https://api.commandcode.ai/alpha/billing/credits`:
//
//   {
//     credits: {
//       monthlyCredits:   67.2153,
//       purchasedCredits:  0,
//       freeCredits:       0,
//     },
//     windowLimits: {
//       limited: true,
//       fiveHour: { used: 1.58, cap: 14, exceeded: false, resetAt: 1795781906802 },
//       weekly:   { used: 2.78, cap: 35, exceeded: false, resetAt: 1796311908197 },
//     },
//   }
//
// The plan and the cycle boundaries come from
// `https://api.commandcode.ai/alpha/billing/subscriptions`:
//
//   { data: { status: "active", planId: "individual-goat",
//             currentPeriodStart: "...", currentPeriodEnd: "..." } }
//
// Amounts are USD; reset timestamps are Unix milliseconds. All functions here
// are pure and have no OpenCode imports, so they are unit-tested with plain
// Node (`node tmp/test-usage.mjs`).

// Credit pool bundled with every plan, in **credits** per billing cycle (not
// dollars). Copied from the CommandCode CLI (`GET_PLAN_TOTAL_CREDITS`). The
// API reports the remaining pool in the same credit units. The panel only
// shows percentages: the dollar value of a credit depends on the model, so an
// absolute "$70"/"$100" label would be misleading.
export const PLAN_CREDITS = Object.freeze({
  "individual-go": 10,
  "individual-goat": 70,
  "individual-pro": 30,
  "individual-pro-v1": 80,
  "individual-provider": 15,
  "individual-max": 150,
  "individual-ultra": 300,
  "teams-pro": 40,
})

export const PLAN_NAMES = Object.freeze({
  "individual-go": "Go",
  "individual-goat": "GOAT",
  "individual-pro": "Pro",
  "individual-pro-v1": "Pro",
  "individual-provider": "Provider",
  "individual-max": "Max",
  "individual-ultra": "Ultra",
  "teams-pro": "Teams Pro",
})

// The session sidebar is 42 columns wide and has 2-column padding on both
// sides, so 36 cells leave a small breathing room on the right.
export const BAR_WIDTH = 36

const PLAN_IDS = Object.keys(PLAN_CREDITS).sort((left, right) => right.length - left.length)

export function planInfo(planId) {
  if (typeof planId !== "string" || planId.length === 0) return null
  const normalized = planId.toLowerCase().replaceAll("_", "-")
  const id = PLAN_IDS.find((candidate) => normalized.startsWith(candidate))
  if (!id) return null
  return { id, name: PLAN_NAMES[id] ?? id, monthlyCredits: PLAN_CREDITS[id] }
}

function number(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

function timestamp(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

function dateMs(value) {
  if (typeof value !== "string" && typeof value !== "number") return null
  const parsed = typeof value === "number" ? value : Date.parse(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

// Raw 0..100 percentage, clamped but not rounded: callers round for display.
export function percentOf(used, total) {
  const cap = Number(total)
  const spent = Number(used)
  if (!Number.isFinite(cap) || cap <= 0) return 0
  if (!Number.isFinite(spent) || spent <= 0) return 0
  return Math.min((spent / cap) * 100, 100)
}

export function meterPercent(meter) {
  const value = Number(meter?.percent)
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(100, Math.round(value)))
}

export function meterTone(meter) {
  if (meter?.limited === true) return "error"
  const percent = meterPercent(meter)
  if (percent >= 90) return "error"
  if (percent >= 75) return "warning"
  return "success"
}

// Number of filled cells. A non-zero usage always shows at least one cell so a
// small percentage does not look like an empty track.
export function barFill(meter, width = BAR_WIDTH) {
  const size = Math.max(1, Math.round(Number(width) || 0))
  const percent = meterPercent(meter)
  if (percent <= 0) return 0
  return Math.min(size, Math.max(1, Math.round((size * percent) / 100)))
}

// Compact "3h 14m" style countdown used next to "Resets in". Flooring minutes
// matches the CommandCode CLI; the "<1m" bucket covers the last minute.
export function formatReset(resetsAt, now = Date.now()) {
  const left = Number(resetsAt) - Number(now)
  if (!Number.isFinite(left)) return "—"
  if (left <= 0) return "now"

  const minutes = Math.floor(left / 60_000)
  if (minutes < 1) return "<1m"
  if (minutes < 60) return `${minutes}m`

  const hours = Math.floor(minutes / 60)
  const restMinutes = minutes % 60
  if (hours < 24) return restMinutes === 0 ? `${hours}h` : `${hours}h ${restMinutes}m`

  const days = Math.floor(hours / 24)
  const restHours = hours % 24
  return restHours === 0 ? `${days}d` : `${days}d ${restHours}h`
}

export function resetLabel(resetsAt, now = Date.now()) {
  const value = formatReset(resetsAt, now)
  if (value === "now") return "Resets now"
  if (value === "—") return "Reset unknown"
  return `Resets in ${value}`
}

function windowRow(key, label, meter) {
  if (!meter || typeof meter !== "object") return undefined
  const used = number(meter.used)
  const cap = number(meter.cap)
  if (cap <= 0) return undefined
  return {
    key,
    label,
    used,
    cap,
    percent: percentOf(used, cap),
    exceeded: meter.exceeded === true,
    limited: meter.exceeded === true,
    resetsAt: timestamp(meter.resetAt),
  }
}

// Turns the two API payloads into the stable shape consumed by the TUI and the
// RPC output. `reason` is set by the HTTP layer for failures.
export function projectUsage(payload = {}, now = Date.now()) {
  const creditsRoot = payload.credits ?? null
  const credits = creditsRoot?.credits ?? null
  const subscription = payload.subscription?.data ?? null
  const summary = payload.summary ?? null

  const monthlyRemaining = number(credits?.monthlyCredits)
  const purchasedRemaining = number(credits?.purchasedCredits)
  const freeRemaining = number(credits?.freeCredits)
  const totalRemaining = monthlyRemaining + purchasedRemaining + freeRemaining

  const plan = subscription ? planInfo(subscription.planId) : null
  const status = typeof subscription?.status === "string" ? subscription.status : null
  const active = status === "active"
  const planCredits = plan?.monthlyCredits ?? null

  // Mirrors the CLI's projectUsageView: an active plan contributes its full
  // monthly allowance to the pool even after the remaining balance drops; a
  // plan without a known allowance uses the reported spend instead.
  const spentReported = number(summary?.totalCost)
  const totalPool =
    credits !== null && planCredits !== null && active
      ? Math.max(planCredits, monthlyRemaining) + purchasedRemaining + freeRemaining
      : totalRemaining + spentReported

  const spent = Math.max(0, totalPool - totalRemaining)
  const hasCredits = credits !== null

  const cycle =
    hasCredits && totalPool > 0
      ? {
          spent,
          remaining: totalRemaining,
          total: totalPool,
          percent: percentOf(spent, totalPool),
          resetsAt: dateMs(subscription?.currentPeriodEnd),
        }
      : null

  const limits = creditsRoot?.windowLimits ?? {}
  const windows = [
    windowRow("fiveHour", "5-hour window", limits.fiveHour),
    windowRow("weekly", "Weekly", limits.weekly),
  ].filter(Boolean)

  const available = credits !== null || subscription !== null

  return {
    available,
    reason: typeof payload.reason === "string" ? payload.reason : available ? null : "no-billing-data",
    plan,
    status,
    cycle,
    windows,
    requests: summary ? number(summary.totalCount) : null,
    fetchedAt: now,
  }
}

// Compact summary shown in the heading while the panel is collapsed.
export function usageSummary(rows) {
  if (!Array.isArray(rows)) return ""
  const cycle = rows.find((row) => row.key === "cycle")
  if (cycle) return `cycle ${meterPercent(cycle.meter)}%`
  const highest = rows.reduce(
    (best, row) => (meterPercent(row.meter) > meterPercent(best?.meter) ? row : best),
    undefined,
  )
  return highest ? `${highest.label.toLowerCase()} ${meterPercent(highest.meter)}%` : ""
}

export function unavailable(reason, now = Date.now()) {
  return projectUsage({ reason }, now)
}
