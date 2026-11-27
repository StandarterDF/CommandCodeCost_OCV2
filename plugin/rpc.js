// RPC contract shared by the server plugin and the TUI panel.
//
// The server owns the CommandCode API key (it resolves it from the active
// `commandcode` integration) and the HTTP calls; the TUI asks for a projected
// usage view and draws it. `force` bypasses the server-side cache.

import { Rpc } from "@opencode/plugin/rpc"

const nullableString = { anyOf: [{ type: "string" }, { type: "null" }] }
const nullableNumber = { anyOf: [{ type: "number" }, { type: "null" }] }

const plan = {
  anyOf: [
    { type: "null" },
    {
      type: "object",
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        monthlyCredits: { type: "number" },
      },
      required: ["id", "name", "monthlyCredits"],
      additionalProperties: false,
    },
  ],
}

const cycle = {
  anyOf: [
    { type: "null" },
    {
      type: "object",
      properties: {
        spent: { type: "number" },
        remaining: { type: "number" },
        total: { type: "number" },
        percent: { type: "number" },
        resetsAt: nullableNumber,
      },
      required: ["spent", "remaining", "total", "percent", "resetsAt"],
      additionalProperties: false,
    },
  ],
}

const window = {
  type: "object",
  properties: {
    key: { type: "string" },
    label: { type: "string" },
    used: { type: "number" },
    cap: { type: "number" },
    percent: { type: "number" },
    exceeded: { type: "boolean" },
    limited: { type: "boolean" },
    resetsAt: nullableNumber,
  },
  required: ["key", "label", "used", "cap", "percent", "exceeded", "limited", "resetsAt"],
  additionalProperties: false,
}

const usage = {
  type: "object",
  properties: {
    available: { type: "boolean" },
    reason: nullableString,
    plan,
    status: nullableString,
    cycle,
    windows: { type: "array", items: window },
    requests: nullableNumber,
    fetchedAt: { type: "number" },
  },
  required: ["available", "reason", "plan", "status", "cycle", "windows", "requests", "fetchedAt"],
  additionalProperties: false,
}

export const CommandCode = Rpc.define({
  id: "commandcode-cost",
  methods: {
    usage: {
      input: {
        type: "object",
        properties: {
          force: { type: "boolean" },
        },
        additionalProperties: false,
      },
      output: usage,
    },
  },
  events: {},
})
