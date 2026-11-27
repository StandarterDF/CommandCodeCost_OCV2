import assert from "node:assert/strict"
import { DEFAULT_BASE_URL, fetchUsage } from "../plugin/api.js"

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0)
const KEY = "user_test_0123456789abcdef"

function response(status, data) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return data
    },
  }
}

function mockFetch(routes) {
  const calls = []
  const impl = async (url, init) => {
    calls.push({ url, init })
    const path = new URL(url).pathname + new URL(url).search
    const handler = routes[path] ?? routes[new URL(url).pathname]
    if (!handler) return response(404, null)
    return handler(url, init)
  }
  return { impl, calls }
}

// No key: the panel is hidden and no request is made.
{
  let called = false
  const view = await fetchUsage({
    apiKey: "",
    now: NOW,
    fetchImpl: async () => {
      called = true
      return response(200, {})
    },
  })
  assert.equal(called, false)
  assert.equal(view.available, false)
  assert.equal(view.reason, "not-authenticated")
}

// Normal account without an org: no orgId parameter is added.
{
  const { impl, calls } = mockFetch({
    "/alpha/whoami": () => response(200, { success: true, user: { id: "u1" }, org: null }),
    "/alpha/billing/credits": () =>
      response(200, {
        credits: { monthlyCredits: 67.2153460576, purchasedCredits: 0, freeCredits: 0 },
        windowLimits: {
          fiveHour: { used: 1.5836248176, cap: 14, resetAt: NOW + 3_600_000 },
          weekly: { used: 2.7846539424, cap: 35, resetAt: NOW + 86_400_000 },
        },
      }),
    "/alpha/billing/subscriptions": () =>
      response(200, {
        success: true,
        data: { status: "active", planId: "individual-goat", currentPeriodEnd: "2026-12-26T15:15:14.000Z" },
      }),
  })

  const view = await fetchUsage({ apiKey: KEY, now: NOW, fetchImpl: impl })
  assert.equal(view.available, true)
  assert.equal(view.plan.name, "GOAT")
  assert.equal(view.cycle.total, 70)
  assert.equal(view.windows.length, 2)
  assert.equal(view.requests, null)

  assert.equal(calls.length, 3)
  assert.equal(calls[0].url, `${DEFAULT_BASE_URL}/alpha/whoami`)
  assert.equal(calls[1].url, `${DEFAULT_BASE_URL}/alpha/billing/credits`)
  assert.equal(calls[2].url, `${DEFAULT_BASE_URL}/alpha/billing/subscriptions`)
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${KEY}`)
}

// Org account: orgId is passed to every scoped endpoint, and the summary is
// requested for the current billing period.
{
  const { impl, calls } = mockFetch({
    "/alpha/whoami": () => response(200, { success: true, org: { id: "org 1" } }),
    "/alpha/billing/credits?orgId=org+1": () =>
      response(200, {
        credits: { monthlyCredits: 30, purchasedCredits: 5, freeCredits: 0 },
      }),
    "/alpha/billing/subscriptions?orgId=org+1": () =>
      response(200, {
        success: true,
        data: {
          status: "active",
          planId: "teams-pro",
          currentPeriodStart: "2026-12-01T00:00:00.000Z",
          currentPeriodEnd: "2027-01-01T00:00:00.000Z",
        },
      }),
    "/alpha/usage/summary?orgId=org+1&since=2026-12-01T00%3A00%3A00.000Z": () =>
      response(200, { totalCount: 42, totalCost: 5 }),
  })

  const view = await fetchUsage({ apiKey: KEY, now: NOW, fetchImpl: impl })
  assert.equal(view.available, true)
  assert.equal(view.plan.name, "Teams Pro")
  // $30 monthly left + $5 purchased against a $40 plan pool: $45 total.
  assert.equal(view.cycle.total, 45)
  assert.equal(view.cycle.remaining, 35)
  assert.equal(view.cycle.spent, 10)
  assert.equal(view.requests, 42)
  assert.equal(calls.length, 4)
  assert.equal(
    calls[3].url,
    `${DEFAULT_BASE_URL}/alpha/usage/summary?orgId=org+1&since=2026-12-01T00%3A00%3A00.000Z`,
  )
}

// Expired key: 401 on whoami stops the flow with a clear reason.
{
  const { impl, calls } = mockFetch({
    "/alpha/whoami": () => response(401, { error: "unauthorized" }),
  })
  const view = await fetchUsage({ apiKey: KEY, now: NOW, fetchImpl: impl })
  assert.equal(view.available, false)
  assert.equal(view.reason, "unauthorized")
  assert.equal(calls.length, 1)
}

// Network failure: fetch throws, the panel keeps a retryable reason.
{
  const view = await fetchUsage({
    apiKey: KEY,
    now: NOW,
    fetchImpl: async () => {
      throw new Error("offline")
    },
  })
  assert.equal(view.available, false)
  assert.equal(view.reason, "network")
}

// Credits endpoint fails but subscriptions succeed: windows are missing, the
// plan and status are still shown.
{
  const { impl } = mockFetch({
    "/alpha/whoami": () => response(200, { success: true }),
    "/alpha/billing/credits": () => response(500, null),
    "/alpha/billing/subscriptions": () =>
      response(200, { success: true, data: { status: "active", planId: "individual-goat" } }),
  })
  const view = await fetchUsage({ apiKey: KEY, now: NOW, fetchImpl: impl })
  assert.equal(view.available, true)
  assert.equal(view.plan.name, "GOAT")
  assert.equal(view.cycle, null)
  assert.deepEqual(view.windows, [])
}

// A custom base URL is honoured for tests and local proxies.
{
  const { impl, calls } = mockFetch({
    "/alpha/whoami": () => response(401, {}),
  })
  const view = await fetchUsage({ apiKey: KEY, baseUrl: "http://127.0.0.1:9090/", now: NOW, fetchImpl: impl })
  assert.equal(view.reason, "unauthorized")
  assert.equal(calls[0].url, "http://127.0.0.1:9090/alpha/whoami")
}

console.log("api.js: ok")
