import manifest from "../manifest"

type Fields = Record<string, unknown>
type Request = { name: string, parameters: Fields | string }
const object = (v: unknown): v is Fields => !!v && typeof v === "object" && !Array.isArray(v)
const positive = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) > 0
const fail = (message: string) => ({ success: false as const, message })

function textOf(value: unknown): string {
  if (typeof value === "string") return value
  if (!Array.isArray(value)) return ""
  return value.map(part => typeof part === "string" ? part :
    object(part) && typeof part.text === "string" ? part.text : "").join("")
}

function preview(text: string, max = 240) {
  const characters = Array.from(text)
  return characters.length > max ? characters.slice(0, max).join("") + "…" : text
}

function readChat(chat: Fields, self: string) {
  const type = String(chat.type)
  if (!["personal_chat", "bot_chat", "private_group", "private_supergroup", "public_supergroup"].includes(type))
    return []
  if (!positive(chat.id) || !Array.isArray(chat.messages)) throw new Error()
  const peer = (type.endsWith("chat") ? "user" : type === "private_group" ? "chat" : "channel") + chat.id
  const messages = chat.messages.filter(object).filter(m => m.type === "message")
  const sent = new Set(messages.filter(m => m.from_id === self && positive(m.id)).map(m => m.id))
  return messages.flatMap(m => {
    // Never guess authorship from names, forwarded_from_id or anonymous channel posts.
    if (typeof m.from_id !== "string" || !/^user[1-9]\d*$/.test(m.from_id)) return []
    const seconds = typeof m.date_unixtime === "string" && /^\d+$/.test(m.date_unixtime)
      ? Number(m.date_unixtime) : m.date_unixtime
    if (!positive(m.id) || !positive(seconds) || seconds > 253402300799) throw new Error()
    const mine = m.from_id === self
    return [{
      id: m.id, peer, chat: typeof chat.name === "string" ? chat.name : "Unnamed chat",
      sender: typeof m.from === "string" ? m.from : "Unknown", mine,
      direct: type === "personal_chat", time: seconds * 1000,
      reply: !mine && (!m.reply_to_peer_id || m.reply_to_peer_id === peer) && sent.has(m.reply_to_message_id),
      media: m.photo ? "photo" : m.file ? "file" : null, text: textOf(m.text),
    }]
  })
}

// Use the local calendar day rather than a trailing 24-hour window.
export function recap({ name, parameters }: Request, now = new Date()) {
  if (!Object.hasOwn(manifest.functions, name)) return fail("Unknown Telegram action.")
  try {
    const p = typeof parameters === "string" ? JSON.parse(parameters) as unknown : parameters
    if (!object(p) || typeof p.snapshot !== "string" || p.snapshot.length > 1_000_000)
      return fail("Provide a redacted Telegram Desktop JSON excerpt up to 1,000,000 characters.")
    const source = JSON.parse(p.snapshot) as unknown
    if (!object(source)) throw new Error()
    const chats = object(source.chats) ? source.chats.list : [source]
    if (!Array.isArray(chats) || !chats.every(c => object(c) && Array.isArray(c.messages) && typeof c.type === "string"))
      throw new Error()
    const owner = object(source.personal_information) ? source.personal_information.user_id : undefined
    const id = p.userId ?? owner
    if (!(positive(id) || (typeof id === "string" && /^[1-9]\d{0,15}$/.test(id))) ||
      (owner !== undefined && String(id) !== String(owner)))
      return fail("Provide your numeric user ID matching the export.")
    const offset = p.offset ?? 0
    if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0)
      return fail("Use a non-negative integer offset.")
    const zone = p.timeZone ?? "UTC"
    if (typeof zone !== "string" || zone.length > 80) return fail("Choose an IANA time zone.")
    const day = new Intl.DateTimeFormat("sv-SE", { timeZone: zone })
    const today = day.format(now)
    const messages = chats.flatMap(chat => readChat(chat, "user" + id))
      .sort((a, b) => b.time - a.time || b.id - a.id)
    const skipped = chats.reduce((count, chat) => count + chat.messages.length, 0) - messages.length
    const received = messages.filter(m => !m.mine && day.format(m.time) === today)
    const seen = new Set<string>()
    const phrase = typeof p.phrase === "string" ? p.phrase.trim().toLowerCase() : ""
    if (name === "telegram_find" && !phrase) return fail("Provide a phrase to find.")
    const rows = name === "telegram_today" ? received : messages.filter(m => {
      switch (name) {
        case "telegram_sent": return m.mine
        case "telegram_replies": return m.reply
        case "telegram_files": return !m.mine && m.media
        case "telegram_find": return m.text.toLowerCase().includes(phrase)
        case "telegram_waiting":
          if (!m.direct || seen.has(m.peer)) return false
          seen.add(m.peer)
          return !m.mine
      }
    })
    const items = rows.slice(offset, offset + 10).map(m => ({
      chat: preview(m.chat, 100), id: m.id, sender: m.mine ? "You" : preview(m.sender, 100), outgoing: m.mine,
      at: new Date(m.time).toISOString(), media: m.media,
      excerpt: preview(m.text),
    }))
    return { success: true as const, results: {
      today, timeZone: zone, receivedToday: received.length, total: rows.length, skipped,
      latestInExport: messages.length ? new Date(messages[0].time).toISOString() : null,
      items, nextOffset: offset + items.length < rows.length ? offset + items.length : null,
    } }
  } catch (error) {
    return fail(error instanceof RangeError ? "Choose an IANA time zone." : "Check the Telegram Desktop JSON and Unix timestamps.")
  }
}

export default async function telegram(request: Request) {
  return recap(request)
}
