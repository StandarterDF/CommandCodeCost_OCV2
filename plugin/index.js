// CommandCode Cost — server companion.
//
// The TUI panel cannot read the OpenCode credential store or the filesystem
// reliably, so the server part owns both: it resolves the CommandCode API key
// from the active `commandcode` integration (falling back to the environment
// and the CommandCode CLI's auth file), calls the billing API, and exposes the
// projected view through RPC. The TUI (`tui.tsx`) only renders that view.
//
// Endpoints and auth follow the CommandCode CLI (`/usage` overlay):
//   GET https://api.commandcode.ai/alpha/billing/credits
//   GET https://api.commandcode.ai/alpha/billing/subscriptions
//
// No key is ever logged or sent anywhere except api.commandcode.ai.

import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

import { DEFAULT_BASE_URL, fetchUsage } from "./api.js"
import { extractApiKey } from "./key.js"
import { CommandCode } from "./rpc.js"
import { unavailable } from "./usage.js"

const CACHE_MS = 30_000
const KEY_ENV = ["COMMAND_CODE_API_KEY", "COMMANDCODE_API_KEY", "CMD_API_KEY"]

async function readCliKey() {
  try {
    const path = join(homedir(), ".commandcode", "auth.json")
    const raw = await readFile(path, "utf8")
    const data = JSON.parse(raw)
    return extractApiKey(data?.apiKey) ?? extractApiKey(data)
  } catch {
    return undefined
  }
}

async function fromIntegration(ctx) {
  try {
    const connection = await ctx.integration?.connection?.active?.("commandcode")
    if (!connection) return undefined
    const credential = await ctx.integration.connection.resolve(connection)
    return extractApiKey(credential)
  } catch {
    return undefined
  }
}

// Priority: explicit plugin option, environment, the credential OpenCode uses
// for the provider, then the CommandCode CLI login file.
export async function resolveApiKey(ctx) {
  const option = extractApiKey(ctx?.options?.apiKey)
  if (option) return option

  for (const name of KEY_ENV) {
    const key = extractApiKey(process.env[name])
    if (key) return key
  }

  const integrated = await fromIntegration(ctx)
  if (integrated) return integrated

  return readCliKey()
}

export default {
  id: "commandcode.cost",

  async setup(ctx) {
    if (typeof ctx.rpc?.register !== "function") return

    const baseUrl =
      typeof ctx.options?.baseUrl === "string" && ctx.options.baseUrl
        ? ctx.options.baseUrl
        : process.env.COMMANDCODE_API_BASE || DEFAULT_BASE_URL
    const cacheMs =
      Number.isFinite(ctx.options?.cacheMs) && Number(ctx.options.cacheMs) >= 0
        ? Number(ctx.options.cacheMs)
        : CACHE_MS

    let cache = { key: "", at: 0, view: undefined }

    const usage = async (input) => {
      const now = Date.now()
      const apiKey = await resolveApiKey(ctx)
      if (!apiKey) return unavailable("not-authenticated", now)

      if (!input?.force && cache.view && cache.key === apiKey && now - cache.at < cacheMs) {
        return cache.view
      }

      const view = await fetchUsage({ apiKey, baseUrl, now })
      cache = { key: apiKey, at: now, view }
      return view
    }

    const registration = await ctx.rpc.register(CommandCode, { usage })

    return () => {
      try {
        const pending = registration?.dispose?.()
        if (pending && typeof pending.catch === "function") pending.catch(() => undefined)
      } catch {
        // Cleanup must never throw.
      }
    }
  },
}
