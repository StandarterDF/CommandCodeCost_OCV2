// CommandCode billing API client.
//
// The endpoints mirror what the CommandCode CLI's `/usage` overlay calls:
//
//   GET /alpha/whoami
//   GET /alpha/billing/credits?orgId=...
//   GET /alpha/billing/subscriptions?orgId=...
//   GET /alpha/usage/summary?orgId=...&since=...
//
// Auth is `Authorization: Bearer <user_...>`. The API is undocumented and
// marked alpha, so every call is defensive: a failed endpoint degrades the
// panel instead of throwing. This module has no OpenCode imports and can be
// tested with plain Node (`node tmp/test-api.mjs`).

import { unavailable, projectUsage } from "./usage.js"

export const DEFAULT_BASE_URL = "https://api.commandcode.ai"

const DEFAULT_TIMEOUT_MS = 8_000

// Performs one JSON request and never throws. A non-2xx response keeps its
// status so the caller can tell an expired key from a network failure.
export async function requestJson(fetchImpl, url, { headers, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), Math.max(1, Number(timeoutMs) || DEFAULT_TIMEOUT_MS))
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers,
      signal: controller.signal,
    })
    let data = null
    try {
      data = await response.json()
    } catch {
      data = null
    }
    return { ok: response.ok === true, status: Number(response.status) || 0, data }
  } catch {
    return { ok: false, status: 0, data: null }
  } finally {
    clearTimeout(timer)
  }
}

function reasonFor(result) {
  if (result?.status === 401 || result?.status === 403) return "unauthorized"
  if (result?.status === 0) return "network"
  return "api"
}

function withOrg(path, orgId, extra) {
  const params = new URLSearchParams()
  if (orgId) params.set("orgId", orgId)
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value))
  }
  const query = params.toString()
  return query ? `${path}?${query}` : path
}

export function authHeaders(apiKey) {
  return {
    Authorization: `Bearer ${apiKey}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  }
}

// Fetches the account usage and returns the projected view from `usage.js`.
// `fetchImpl` and `now` are injectable for tests.
export async function fetchUsage(options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const apiKey = typeof options.apiKey === "string" ? options.apiKey.trim() : ""
  if (!apiKey) return unavailable("not-authenticated", now)

  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  if (typeof fetchImpl !== "function") return unavailable("network", now)

  const baseUrl = String(options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "")
  const headers = authHeaders(apiKey)
  const request = (path) => requestJson(fetchImpl, `${baseUrl}${path}`, { headers, timeoutMs: options.timeoutMs })

  const whoami = await request("/alpha/whoami")
  if (whoami.status === 401 || whoami.status === 403) return unavailable("unauthorized", now)
  const orgId = whoami.data?.org?.id ?? null

  const [credits, subscription] = await Promise.all([
    request(withOrg("/alpha/billing/credits", orgId)),
    request(withOrg("/alpha/billing/subscriptions", orgId)),
  ])

  if (credits.status === 401 || subscription.status === 401) return unavailable("unauthorized", now)
  if (credits.status === 403 || subscription.status === 403) return unavailable("unauthorized", now)

  if (credits.data === null && subscription.data === null) {
    return unavailable(reasonFor(credits.status === 0 ? credits : subscription), now)
  }

  // The summary is only needed for the reported spend/request count. It is
  // scoped to the current billing period, like the CLI does.
  let summary = null
  const periodStart = subscription.data?.data?.currentPeriodStart
  if (periodStart) {
    const result = await request(withOrg("/alpha/usage/summary", orgId, { since: periodStart }))
    summary = result.data
  }

  return projectUsage(
    {
      credits: credits.data,
      subscription: subscription.data,
      summary,
      reason: credits.data || subscription.data ? null : reasonFor(credits),
    },
    now,
  )
}
