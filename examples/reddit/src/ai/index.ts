import manifest from "../manifest"

type Params = Record<string, unknown>
type Comment = {
  id: string, parent: string, author: string, body: string, score: number, created: number
}

function parseThread(snapshot: unknown) {
  if (typeof snapshot !== "string" || snapshot.length > 1_000_000) throw new Error()
  const pair = JSON.parse(snapshot)
  const post = pair?.[0]?.data?.children?.[0]
  const roots = pair?.[1]?.data?.children
  if (!Array.isArray(pair) || post?.kind !== "t3" || typeof post.data?.id !== "string"
    || !/^[a-z0-9]+$/.test(post.data.id) || !Array.isArray(roots)) throw new Error()

  const byId = new Map<string, Comment>()
  const stack = [...roots].reverse()
  let omittedBranches = 0
  while (stack.length) {
    const node = stack.pop()
    if (node?.kind === "more") {
      omittedBranches++
      continue
    }
    const d = node?.data
    if (node?.kind !== "t1" || typeof d?.id !== "string" || !/^[a-z0-9]+$/.test(d.id)
      || typeof d.parent_id !== "string" || typeof d.author !== "string" || d.author.length > 64
      || typeof d.body !== "string") throw new Error()
    if (d.replies) {
      if (!Array.isArray(d.replies.data?.children)) throw new Error()
      for (const child of d.replies.data.children.slice().reverse()) stack.push(child)
    }
    if (d.author === "[deleted]" || /^\[(removed|deleted)\]$/.test(d.body)) continue
    byId.set("t1_" + d.id, {
      id: "t1_" + d.id, parent: d.parent_id, author: d.author, body: d.body,
      score: Number.isFinite(d.score) && !d.score_hidden ? d.score : 0,
      created: Number.isFinite(d.created_utc) ? d.created_utc : 0,
    })
  }
  return { post: post.data, byId, omittedBranches }
}

export default async function aiActions(request: { name: string, parameters: Params | string }) {
  try {
    const { name, parameters } = request
    if (typeof name !== "string" || !Object.hasOwn(manifest.functions, name)) return { success: false, message: "Unknown Reddit action." }
    const p: Params = typeof parameters === "string" ? JSON.parse(parameters) : parameters
    const { post, byId, omittedBranches } = parseThread(p.snapshot)
    const handle = p.author ?? post.author
    if (typeof handle !== "string" || !/^(?:\/?u\/)?[a-z0-9_-]+$/i.test(handle))
      return { success: false, message: "Provide the Reddit handle whose replies you want to check." }
    const author = handle.replace(/^\/?u\//i, "").toLowerCase()
    const mine = (c?: Comment) => c?.author.toLowerCase() === author
    const all = [...byId.values()]
    const replied = new Set(all.filter(mine).map(c => c.parent))
    const pending = (c: Comment) => !mine(c) && !replied.has(c.id)
    const questions = all.filter(c => !mine(c) && c.body.split("\n").some(line =>
      !/^\s*(>|&gt;)/.test(line) && /[?？]/.test(line)))
    const open = questions.filter(pending)
    const summary = {
      author, visibleComments: all.length, participants: new Set(all.map(c => c.author.toLowerCase())).size,
      questions: questions.length, withoutDirectReply: open.length, omittedBranches,
    }
    let rows: Comment[] = []
    let contextIncomplete = false
    switch (name) {
      case "reddit_overview":
        break
      case "reddit_questions":
        rows = open.sort((a, b) => b.score - a.score)
        break
      case "reddit_followups":
        rows = all.filter(c => pending(c) && mine(byId.get(c.parent))).sort((a, b) => b.created - a.created)
        break
      case "reddit_search": {
        const phrase = typeof p.phrase === "string" && p.phrase.trim().toLowerCase()
        if (!phrase) return { success: false, message: "Provide a phrase to search for." }
        rows = all.filter(c => c.body.toLowerCase().includes(phrase))
        break
      }
      case "reddit_context": {
        let c = typeof p.id === "string" ? byId.get("t1_" + p.id.replace(/^t1_/, "")) : undefined
        if (!c) return { success: false, message: "Comment not visible in this snapshot." }
        const seen = new Set<string>()
        while (c && !seen.has(c.id)) {
          seen.add(c.id)
          rows.push(c)
          c = byId.get(c.parent)
        }
        rows.reverse()
        contextIncomplete = rows[0].parent !== "t3_" + post.id
        break
      }
    }

    const start = p.offset ?? 0
    if (typeof start !== "number" || !Number.isSafeInteger(start) || start < 0)
      return { success: false, message: "Use a non-negative integer offset." }
    const items = rows.slice(start, start + 10).map(({ id, author, body }) => ({
      id, author, excerpt: body.length > 300 ? body.slice(0, 300) + "…" : body,
      url: "https://www.reddit.com/comments/" + post.id + "/_/" + id.slice(3) + "/",
    }))
    const nextOffset = start + items.length < rows.length ? start + items.length : null
    return { success: true, results: { ...summary, contextIncomplete, total: rows.length, items, nextOffset } }
  } catch {
    return { success: false, message: "Supply saved Reddit post and comment Listings as JSON (up to 1,000,000 characters)." }
  }
}
