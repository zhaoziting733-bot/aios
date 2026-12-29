const test = require("node:test")
const assert = require("node:assert/strict")
const review = require("./dist/ai").default
const manifest = require("./dist/manifest").default
const widget = require("./dist/ui/widget").default

const listing = (...children) => ({ kind: "Listing", data: { children } })
const post = listing({ kind: "t3", data: { id: "abc", author: "Rae" } })
function comment(id, author, body, parent_id = "t3_abc", replies = "", score = 1) {
  return { kind: "t1", data: { id, author, body, parent_id, replies, score } }
}
const snapshot = JSON.stringify([post, listing(
  comment("a", "Lou", "How much?", "t3_abc", listing(
    comment("b", "RAE", "Free.", "t1_a", listing(
      comment("c", "lou", "Shipping too？", "t1_b")
    ))
  )),
  comment("d", "Sam", "> Is it free?\nYes."),
  comment("e", "Kim", "Open <today>?", "t3_abc", listing(
    comment("f", "Ray", "Yes", "t1_e"),
    { kind: "more" }
  ), 8),
  comment("g", "[deleted]", "[removed]", "t3_abc", listing(
    comment("h", "Pat", "Monday", "t1_g")
  ))
)])
const run = (name, inputs = {}) => review({name: "reddit_" + name, parameters: { snapshot, ...inputs }})

test("all manifest actions are callable with a saved thread", async () => {
  for (const [name, action] of Object.entries(manifest.functions)) {
    assert.equal(name, action.function.name)
    const parameters = JSON.stringify({ snapshot, phrase: "shipping", id: "c" })
    assert.equal((await review({ name, parameters })).success, true)
  }
  const {results: r} = await run("overview")
  assert.deepEqual([r.visibleComments, r.participants, r.omittedBranches], [7, 6, 1])
})

test("author-specific reply coverage skips quotes and respects rank", async () => {
  const {results: r} = await run("questions")
  assert.deepEqual([r.questions, r.withoutDirectReply], [3, 2])
  assert.deepEqual(r.items.map(c => c.id), ["t1_e", "t1_c"])
  assert.deepEqual((await run("questions", {author: "u/Ray"})).results.items.map(c => c.id), ["t1_a", "t1_c"])
  assert.equal((await run("followups", {author: "/u/rae"})).results.items[0].id, "t1_c")
})

test("find a phrase, then walk back to the original question", async () => {
  const [hit] = (await run("search", {phrase: "SHIPPING"})).results.items
  assert.equal(hit.url, "https://www.reddit.com/comments/abc/_/c/")
  const context = (await run("context", {id: hit.id})).results
  assert.deepEqual(context.items.map(c => c.id), ["t1_a", "t1_b", "t1_c"])
  assert.equal(context.contextIncomplete, false)
  assert.equal((await run("context", {id: "h"})).results.contextIncomplete, true)
})

test("pages do not double count a repeated comment", async () => {
  const rows = Array.from({length: 11}, (_, i) => comment(String(i), "Lou", "When?"))
  const data = {snapshot: JSON.stringify([post, listing(...rows, rows[0])])}
  const first = (await run("questions", data)).results
  assert.equal(first.total, 11)
  assert.equal(first.items.length, 10)
  const last = (await run("questions", {...data, offset: first.nextOffset})).results
  assert.equal(last.items[0].id, "t1_10")
  assert.equal(last.nextOffset, null)
})

test("invalid parameters return errors without echoing input", async () => {
  for (const [name, params] of [["search", {phrase: " "}], ["context", {id: "g"}],
    ["context", {id: "missing"}], ["overview", {offset: -1}], ["overview", {snapshot: "sensitive"}],
    ["overview", {snapshot: "{}"}], ["overview", {snapshot: " ".repeat(1000001)}], ["unknown", {}]]) {
    const response = await run(name, params)
    assert.equal(response.success, false)
    assert.doesNotMatch(response.message, /sensitive/)
  }
})

test("widget renders the queue as text with links and no raw snapshot", async () => {
  const html = String(await widget({action: "review", values: {snapshot}}))
  assert.match(html, /2 of 3 questions/)
  assert.match(html, /Open &lt;today&gt;\?/)
  assert.doesNotMatch(html, /<today>|How much/)
})
