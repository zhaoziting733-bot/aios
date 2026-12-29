import { test, beforeEach, afterEach } from "node:test"
import assert from "node:assert/strict"
import drive from "../src/ai"
import widget from "../src/ui/widget"
import manifest from "../src/manifest"

const saved = { ...process.env }
const original = globalThis.fetch
const file = {
  id: "doc_2", name: "Q1 <draft>", mimeType: "application/pdf",
  modifiedTime: "2025-09-01T00:30:00+02:00",
}
const recent = (parameters = {}) => drive({ name: "drive_recent", parameters })
let calls: URL[]
beforeEach(() => {
  calls = []
  process.env.DRIVE_FOLDER_ID = "only_here"
  process.env.DRIVE_API_KEY = "fixture-key"
  globalThis.fetch = async (url, options) => {
    calls.push(new URL(String(url)))
    assert.equal(new Headers(options?.headers).get("x-goog-api-key"), "fixture-key")
    assert.equal(options?.redirect, "error")
    assert.ok(options?.signal)
    return Response.json({ files: [file], incompleteSearch: true, nextPageToken: "a+b/=" })
  }
})
afterEach(() => {
  globalThis.fetch = original
  process.env = { ...saved }
})

test("recent files remain scoped to the configured folder and do not expose configuration", async () => {
  const result = await recent({ folder: "another", q: "ignored" })
  assert.ok(result.success)
  assert.equal(calls[0].origin + calls[0].pathname, "https://www.googleapis.com/drive/v3/files")
  assert.equal(calls[0].searchParams.get("q"), "'only_here' in parents and trashed = false")
  assert.equal(calls[0].searchParams.get("pageSize"), "10")
  assert.equal(calls[0].searchParams.get("supportsAllDrives"), "true")
  assert.equal(calls[0].searchParams.get("includeItemsFromAllDrives"), "true")
  assert.doesNotMatch(calls[0].href + JSON.stringify(result), /fixture-key/)
  assert.equal(result.results.items[0].url, "https://drive.google.com/open?id=doc_2")
  assert.equal(result.results.items[0].modifiedTime, "2025-08-31T22:30:00.000Z")
  assert.ok(result.results.incomplete)
  assert.equal(result.results.nextCursor, "a+b/=")
})

test("Drive syntax escapes apostrophes and backslashes and preserves opaque cursors", async () => {
  const parameters = { prefix: "Q4\\O'Brien & 王", kind: "pdf", cursor: "a+b/=" }
  assert.ok((await drive({ name: "drive_find", parameters })).success)
  assert.equal(calls[0].searchParams.get("q"),
    "'only_here' in parents and trashed = false and name contains 'Q4\\\\O\\'Brien & 王' and mimeType = 'application/pdf'")
  assert.equal(calls[0].searchParams.get("pageToken"), parameters.cursor)
})

test("also accepts serialized action parameters and rejects malformed input", async () => {
  for (const parameters of ["null", "[]", "invalid"]) {
    assert.equal((await drive({ name: "drive_recent", parameters })).success, false)
  }
  assert.equal(calls.length, 0)
  assert.ok((await drive({ name: "drive_find", parameters: JSON.stringify({ prefix: "Project" }) })).success)
  assert.match(calls[0].searchParams.get("q")!, /name contains 'Project'/)
})

test("an empty page can still have a continuation", async () => {
  globalThis.fetch = async () => Response.json({ files: [], nextPageToken: "next" })
  const r = await recent()
  assert.ok(r.success)
  assert.deepEqual(r.results, { items: [], incomplete: false, nextCursor: "next" })
})

test("bad requests and missing configuration stop before any network operation", async () => {
  for (const args of [{ kind: "unknown" }, { kind: "constructor" }, { cursor: 2 }])
    assert.equal((await recent(args)).success, false)
  assert.equal((await drive({ name: "other" })).success, false)
  for (const prefix of [null, " ", "x".repeat(256), "two\nlines"])
    assert.equal((await drive({ name: "drive_find", parameters: { prefix } })).success, false)
  process.env.DRIVE_FOLDER_ID = "not an ID"
  assert.equal((await recent()).success, false)
  delete process.env.DRIVE_API_KEY
  process.env.DRIVE_FOLDER_ID = "folder"
  assert.equal((await recent()).success, false)
  assert.equal(calls.length, 0)
})

test("failed and malformed responses keep provider details out of results", async () => {
  for (const response of [
    new Response("fixture-key", { status: 403 }), new Response("", { status: 429 }),
    new Response("invalid JSON"), Response.json({ files: [{ ...file, id: "/invalid" }] }),
    Response.json({ files: "bad" }), Response.json({ files: [], nextPageToken: 7 }), null,
  ]) {
    globalThis.fetch = async () => {
      if (!response) throw new Error("fixture-key")
      return response
    }
    const r = await recent()
    assert.equal(r.success, false)
    assert.doesNotMatch(JSON.stringify(r), /fixture-key/)
  }
})

test("widget waits for a user action and displays text, partial results and continuation", async () => {
  await widget({})
  assert.equal(calls.length, 0)
  const html = String(await widget({ action: "list", values: { prefix: "Q", kind: "pdf" } }))
  assert.match(html, /Q1 &lt;draft&gt;/)
  assert.match(html, /2025-08-31 UTC/)
  assert.match(html, /partial results/)
  assert.match(html, /More pages/)
  assert.match(html, /drive.google.com\/open\?id=doc_2/)
  assert.doesNotMatch(html, /fixture-key|<draft>/)
  assert.deepEqual(manifest.functions.drive_find.function.parameters.required, ["prefix"])
})
