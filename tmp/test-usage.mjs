import assert from "node:assert/strict"
import {
  BAR_WIDTH,
  barFill,
  formatReset,
  meterPercent,
  meterTone,
  percentOf,
  planInfo,
  projectUsage,
  resetLabel,
  unavailable,
  usageSummary,
} from "../plugin/usage.js"

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0)
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

function close(actual, expected, epsilon = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`)
}

// Plan ids come from the subscription payload; names and bundled credits are
// copied from the CommandCode CLI.
assert.deepEqual(planInfo("individual-goat"), {
  id: "individual-goat",
  name: "GOAT",
  monthlyCredits: 70,
})
assert.deepEqual(planInfo("individual_pro"), {
  id: "individual-pro",
  name: "Pro",
  monthlyCredits: 30,
})
assert.equal(planInfo("individual-pro-v1").name, "Pro")
assert.equal(planInfo("teams-pro").monthlyCredits, 40)
assert.equal(planInfo("unknown-plan"), null)
assert.equal(planInfo(""), null)
assert.equal(planInfo(undefined), null)

// Percentages are clamped raw values; display rounds separately.
close(percentOf(1.5836248176, 14), (1.5836248176 / 14) * 100)
assert.equal(percentOf(5, 0), 0)
assert.equal(percentOf(-1, 10), 0)
assert.equal(percentOf(20, 10), 100)
assert.equal(meterPercent({ percent: 3.978 }), 4)
assert.equal(meterPercent({ percent: 7.956 }), 8)
assert.equal(meterPercent({}), 0)
assert.equal(meterPercent(undefined), 0)
assert.equal(meterPercent({ percent: -5 }), 0)
assert.equal(meterPercent({ percent: 250 }), 100)

assert.equal(meterTone({ percent: 74 }), "success")
assert.equal(meterTone({ percent: 75 }), "warning")
assert.equal(meterTone({ percent: 90 }), "error")
assert.equal(meterTone({ percent: 10, limited: true }), "error")

assert.equal(barFill({ percent: 0 }), 0)
assert.equal(barFill({ percent: 1 }), 1)
assert.equal(barFill({ percent: 100 }), BAR_WIDTH)
assert.equal(barFill({ percent: 49 }, 20), 10)

// Countdown formatting matches the CommandCode CLI (same buckets as GoCost).
assert.equal(formatReset(NOW + 3 * HOUR + 14 * MINUTE + 30_000, NOW), "3h 14m")
assert.equal(formatReset(NOW + 6 * DAY + 3 * HOUR, NOW), "6d 3h")
assert.equal(formatReset(NOW + 45 * MINUTE, NOW), "45m")
assert.equal(formatReset(NOW - 1, NOW), "now")
assert.equal(formatReset(NOW + 30_000, NOW), "<1m")
assert.equal(formatReset(undefined, NOW), "—")
assert.equal(resetLabel(NOW + 3 * HOUR, NOW), "Resets in 3h")
assert.equal(resetLabel(undefined, NOW), "Reset unknown")

// Real payload shape captured from api.commandcode.ai (GOAT, current cycle).
const view = projectUsage(
  {
    credits: {
      credits: { belowThreshold: false, creditThreshold: 0, monthlyCredits: 67.2153460576, purchasedCredits: 0, freeCredits: 0 },
      windowLimits: {
        limited: true,
        exceeded: null,
        fiveHour: { used: 1.5836248176, cap: 14, exceeded: false, resetAt: NOW + 3 * HOUR + 14 * MINUTE },
        weekly: { used: 2.7846539424, cap: 35, exceeded: false, resetAt: NOW + 6 * DAY + 3 * HOUR },
      },
      sandboxAccess: true,
    },
    subscription: {
      success: true,
      data: {
        status: "active",
        planId: "individual-goat",
        currentPeriodStart: "2026-11-26T15:15:14.000Z",
        currentPeriodEnd: "2026-12-26T15:15:14.000Z",
      },
    },
    summary: { totalCount: 1879, totalCost: 2.77637397 },
  },
  NOW,
)

assert.equal(view.available, true)
assert.equal(view.reason, null)
assert.equal(view.plan.name, "GOAT")
assert.equal(view.status, "active")
assert.equal(view.requests, 1879)
assert.equal(view.fetchedAt, NOW)

// GOAT bundles 70 credits: 67.2153 remaining means ~3.98% used. Credits are
// not dollars; the panel only shows the percentage.
assert.equal(view.cycle.total, 70)
close(view.cycle.remaining, 67.2153460576)
close(view.cycle.spent, 2.7846539424)
close(view.cycle.percent, (2.7846539424 / 70) * 100)
assert.equal(view.cycle.resetsAt, Date.parse("2026-12-26T15:15:14.000Z"))

assert.deepEqual(
  view.windows.map((window) => window.key),
  ["fiveHour", "weekly"],
)
close(view.windows[0].percent, (1.5836248176 / 14) * 100)
close(view.windows[1].percent, (2.7846539424 / 35) * 100)
assert.equal(view.windows[0].exceeded, false)
assert.equal(view.windows[0].limited, false)

// Windows alone (credits endpoint failed) still render; cycle stays hidden.
const windowsOnly = projectUsage(
  {
    credits: {
      credits: null,
      windowLimits: { fiveHour: { used: 7, cap: 14, resetAt: NOW + HOUR } },
    },
    subscription: { data: { status: "active", planId: "individual-goat" } },
  },
  NOW,
)
assert.equal(windowsOnly.available, true)
assert.equal(windowsOnly.cycle, null)
assert.equal(windowsOnly.windows.length, 1)

// Exceeded window turns the meter red and the percent is capped at 100.
const exceeded = projectUsage(
  {
    credits: {
      credits: { monthlyCredits: 0, purchasedCredits: 0, freeCredits: 0 },
      windowLimits: { fiveHour: { used: 20, cap: 14, exceeded: true, resetAt: NOW } },
    },
    subscription: { data: { status: "active", planId: "individual-goat" } },
  },
  NOW,
)
assert.equal(exceeded.windows[0].exceeded, true)
assert.equal(exceeded.windows[0].limited, true)
assert.equal(meterPercent(exceeded.windows[0]), 100)
assert.equal(meterTone(exceeded.windows[0]), "error")

// No billing payload at all: panel hides with a reason.
const missing = unavailable("not-authenticated", NOW)
assert.equal(missing.available, false)
assert.equal(missing.reason, "not-authenticated")
assert.equal(missing.cycle, null)
assert.deepEqual(missing.windows, [])

assert.equal(usageSummary([{ key: "cycle", label: "GOAT cycle", meter: { percent: 4 } }]), "cycle 4%")
assert.equal(
  usageSummary([
    { key: "fiveHour", label: "5-hour window", meter: { percent: 11 } },
    { key: "weekly", label: "Weekly", meter: { percent: 8 } },
  ]),
  "5-hour window 11%",
)
assert.equal(usageSummary([]), "")
assert.equal(usageSummary(null), "")

console.log("usage.js: ok")
