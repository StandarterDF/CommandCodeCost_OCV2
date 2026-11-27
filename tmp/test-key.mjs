import assert from "node:assert/strict"
import { extractApiKey } from "../plugin/key.js"

const KEY = "user_4NKCw8xVLeLMc4Xw9RdfWpR6QzgmG9aP4HCgoJoZfNfhHj4V9BWb3mRqmHEDRXSPNDj5XyHsUvv8QwU17a6LuTAV"

// The credential value OpenCode stores for a key integration.
assert.equal(extractApiKey({ type: "key", key: KEY }), KEY)
assert.equal(extractApiKey({ type: "key", value: KEY }), KEY)
assert.equal(extractApiKey({ credential: { key: KEY } }), KEY)
assert.equal(extractApiKey({ data: { value: { token: KEY } } }), KEY)
assert.equal(extractApiKey({ type: "oauth", access: KEY }), KEY)
assert.equal(extractApiKey(KEY), KEY)
assert.equal(extractApiKey(`  ${KEY}  `), KEY)

// Not keys: empty values, short strings, strings with whitespace, objects
// without a recognisable field.
assert.equal(extractApiKey(undefined), undefined)
assert.equal(extractApiKey(null), undefined)
assert.equal(extractApiKey(""), undefined)
assert.equal(extractApiKey("short"), undefined)
assert.equal(extractApiKey("two words in a row"), undefined)
assert.equal(extractApiKey({ type: "key" }), undefined)
assert.equal(extractApiKey({ metadata: { key: KEY } }), undefined)
assert.equal(extractApiKey(42), undefined)

// Depth guard: a self-referential object must not recurse forever.
const cycle = { value: null }
cycle.value = cycle
assert.equal(extractApiKey(cycle), undefined)

console.log("key.js: ok")
