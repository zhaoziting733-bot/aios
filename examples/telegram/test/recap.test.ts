import { test } from "node:test"
import assert from "node:assert/strict"
import telegram, { recap } from "../src/ai"
import manifest from "../src/manifest"
import widget from "../src/ui/widget"

const now = new Date("2025-03-09T23:00:00Z")
function entry(id: number, from_id: string, time: string, extra = {}) {
  return { type: "message", id, from_id, from: "Sam", text: "Note " + id,
    date_unixtime: String(Date.parse(time) / 1000), ...extra }
}
const chat = { name: "Studio", id: 22, type: "personal_chat", messages: [
  entry(5, "user22", "2025-03-09T07:05Z", { text: ["Ship ", { type: "bold", text: "NOW" }, "?"],
    reply_to_message_id: 2, forwarded_from_id: "user11" }),
  entry(1, "user22", "2025-03-09T04:59Z"),
  entry(3, "user22", "2025-03-09T05:00Z", { photo: "private/path", text: "" }),
  entry(2, "user11", "2025-03-09T04:59Z"),
  { type: "service", id: 4, actor_id: "user22" },
] }
const base = { snapshot: JSON.stringify(chat), userId: "11", timeZone: "America/New_York" }
function query(name: string, parameters = {}) {
  const result = recap({ name: "telegram_" + name, parameters: { ...base, ...parameters } }, now)
  assert.ok(result.success)
  return result.results
}

test("calendar day follows the caller's time zone across daylight saving and midnight", () => {
  const today = query("today")
  assert.equal(today.today, "2025-03-09")
  assert.deepEqual(today.items.map(m => m.id), [5, 3])
  assert.equal(today.skipped, 1)
  assert.equal(query("today", { timeZone: "UTC" }).total, 3)
  assert.equal(query("today", { timeZone: "Asia/Tokyo" }).total, 0)
  assert.equal(today.latestInExport, "2025-03-09T07:05:00.000Z")
})

test("use sender IDs over names and forwards, reconstruct rich text and omit file paths", () => {
  assert.deepEqual(query("sent").items.map(m => m.id), [2])
  assert.equal(query("find", { phrase: "  ship now " }).items[0].excerpt, "Ship NOW?")
  const files = query("files")
  assert.equal(files.items[0].media, "photo")
  assert.doesNotMatch(JSON.stringify(files), /private|path|user11|user22/)
})

test("skip unknown authors, retain whole characters and search beyond the preview", () => {
  const snapshot = JSON.stringify({ ...chat, messages: [
    entry(1, "channel99", now.toISOString()),
    entry(2, "user22", now.toISOString(), { text: "🌊".repeat(241) + "beach" }),
  ] })
  const result = query("find", { snapshot, phrase: "beach" })
  assert.equal(result.skipped, 1)
  assert.equal(result.items[0].excerpt, "🌊".repeat(240) + "…")
})

test("reply targets and the last speaker are scoped to each conversation", () => {
  const second = { ...chat, id: 33, messages: [
    entry(3, "user33", "2025-03-09T06:00Z", { reply_to_message_id: 2 }),
    entry(8, "user11", "2025-03-09T09:00Z"),
  ] }
  const group = { ...chat, type: "private_group", messages: [
    entry(2, "user11", "2025-03-09T09:00Z"),
    entry(9, "user33", "2025-03-09T09:00Z", { reply_to_message_id: 2, reply_to_peer_id: "channel2" }),
  ] }
  const snapshot = JSON.stringify({ personal_information: { user_id: 11 }, chats: { list: [
    chat, second, group, { ...chat, type: "saved_messages" }, { ...chat, type: "verification_codes" },
  ] } })
  const p = { snapshot, userId: undefined }
  assert.deepEqual(query("replies", p).items.map(m => m.id), [5])
  assert.deepEqual(query("waiting", p).items.map(m => m.id), [5])
  assert.deepEqual(query("sent", p).items.map(m => m.id), [8, 2, 2])
  assert.equal(recap({ name: "telegram_sent", parameters: { snapshot, userId: "22" } }).success, false)
})

test("page equal timestamps by descending id and handle serialized action parameters", async () => {
  const messages = Array.from({ length: 12 }, (_, i) => entry(i + 1, "user11", now.toISOString()))
  const snapshot = JSON.stringify({ ...chat, messages })
  const page = query("sent", { snapshot })
  assert.equal(page.nextOffset, 10)
  const next = await telegram({ name: "telegram_sent", parameters: JSON.stringify({ ...base, snapshot, offset: page.nextOffset }) })
  assert.ok(next.success)
  assert.deepEqual(next.results.items.map(m => m.id), [2, 1])
  assert.equal(next.results.nextOffset, null)
})

test("bad requests fail without echoing the input", async () => {
  for (const parameters of ["invalid", "null", "[]", {}, { snapshot: base.snapshot },
    { ...base, snapshot: "discard me" }, { ...base, snapshot: "x".repeat(1_000_001) },
    { ...base, offset: 0.1 }, { ...base, timeZone: "bad zone" }, { ...base, userId: "Sam" },
    { ...base, snapshot: JSON.stringify({ ...chat, messages: [{ ...chat.messages[0], date_unixtime: "NaN" }] }) }]) {
    const result = await telegram({ name: "telegram_sent", parameters })
    assert.equal(result.success, false)
    assert.doesNotMatch(JSON.stringify(result), /discard me|Sam|Studio/)
  }
  assert.equal((await telegram({ name: "telegram_find", parameters: base })).success, false)
  assert.equal((await telegram({ name: "constructor", parameters: base })).success, false)
})

test("widget only renders the selected messages as text", async () => {
  assert.equal(Object.keys(manifest.functions).length, 6)
  const snapshot = JSON.stringify({ ...chat, messages: [
    entry(1, "user11", now.toISOString(), { text: "<draft>" }),
    entry(2, "user22", now.toISOString(), { text: "unselected" }),
  ] })
  const html = String(await widget({ action: "sent", values: { snapshot, userId: "11" } }))
  assert.match(html, /&lt;draft&gt;/)
  assert.doesNotMatch(html, /unselected|<draft>/)
})
