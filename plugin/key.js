// API-key unwrapping for CommandCode credentials.
//
// OpenCode's `integration.connection.resolve()` returns a credential value that
// may be a plain string or a small union such as `{ type: "key", key }` (the
// shape stored by the CommandCode integration). This helper accepts all of the
// common shapes without walking arbitrary metadata, and rejects strings that
// clearly are not keys (spaces, too short).
//
// Pure module: no OpenCode imports, unit-tested with plain Node.

export function extractApiKey(value, depth = 0) {
  if (depth > 4 || value === null || value === undefined) return undefined
  if (typeof value === "string") {
    const key = value.trim()
    return key.length >= 16 && !/\s/.test(key) ? key : undefined
  }
  if (typeof value !== "object") return undefined

  for (const field of ["key", "apiKey", "token", "access", "accessToken", "secret"]) {
    const key = extractApiKey(value[field], depth + 1)
    if (key) return key
  }
  for (const field of ["value", "credential", "data"]) {
    const key = extractApiKey(value[field], depth + 1)
    if (key) return key
  }
  return undefined
}
