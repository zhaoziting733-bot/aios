import { mime } from "../manifest"

type Request = { name: string, parameters?: Record<string, unknown> | string }
const validId = /^[a-zA-Z0-9_-]+$/
const fail = (message: string) => ({ success: false as const, message })

export default async function drive({ name, parameters = {} }: Request) {
  const folder = typeof process !== "undefined" && process.env.DRIVE_FOLDER_ID
  const key = typeof process !== "undefined" && process.env.DRIVE_API_KEY
  if (!folder || !validId.test(folder) || !key)
    return fail("Configure DRIVE_FOLDER_ID and DRIVE_API_KEY on the server.")
  let p: Record<string, unknown>
  try {
    p = typeof parameters === "string" ? JSON.parse(parameters) : parameters
  } catch {
    return fail("Supply valid JSON parameters.")
  }
  if (!p || typeof p !== "object" || Array.isArray(p) || !["drive_find", "drive_recent"].includes(name))
    return fail("Choose a supported Drive action.")

  const filters = ["'" + folder + "' in parents", "trashed = false"]
  if (name === "drive_find") {
    const prefix = typeof p.prefix === "string" && p.prefix.trim()
    if (!prefix || prefix.length > 255 || /[\x00-\x1f]/.test(prefix))
      return fail("Enter a filename prefix of up to 255 characters.")
    filters.push("name contains '" + prefix.replace(/['\\]/g, "\\$&") + "'")
  }
  if (p.kind !== undefined) {
    if (typeof p.kind !== "string" || !Object.hasOwn(mime, p.kind))
      return fail("Choose a supported file type.")
    filters.push("mimeType = '" + mime[p.kind as keyof typeof mime] + "'")
  }
  const query = new URLSearchParams({
    q: filters.join(" and "), pageSize: "10", orderBy: "modifiedTime desc,name_natural",
    fields: "nextPageToken,incompleteSearch,files(id,name,mimeType,modifiedTime)",
    supportsAllDrives: "true", includeItemsFromAllDrives: "true",
  })
  if (p.cursor !== undefined) {
    if (typeof p.cursor !== "string" || !p.cursor || p.cursor.length > 4096)
      return fail("Use the cursor from the previous page.")
    query.set("pageToken", p.cursor)
  }

  try {
    const response = await fetch("https://www.googleapis.com/drive/v3/files?" + query, {
      headers: { "X-Goog-Api-Key": key }, redirect: "error", signal: AbortSignal.timeout(8000),
    })
    if (response.status === 429) return fail("Drive is busy. Try again later.")
    if (!response.ok) return fail("Drive could not list this folder. Check public access or start a new search.")
    const page: { files?: Record<string, unknown>[], nextPageToken?: string, incompleteSearch?: boolean } = await response.json()
    if (!Array.isArray(page.files) || (page.nextPageToken != null && typeof page.nextPageToken !== "string"))
      return fail("Unexpected Drive response.")
    const items = page.files.map(({ id, name, mimeType, modifiedTime }) => {
      if (typeof id !== "string" || !validId.test(id) || typeof name !== "string"
        || typeof mimeType !== "string" || typeof modifiedTime !== "string" || !Number.isFinite(Date.parse(modifiedTime)))
        throw new Error("Invalid file metadata")
      return { name, mimeType, modifiedTime: new Date(modifiedTime).toISOString(), url: "https://drive.google.com/open?id=" + id }
    })
    return { success: true as const, results: {
      items, incomplete: page.incompleteSearch === true, nextCursor: page.nextPageToken || null,
    } }
  } catch {
    return fail("Could not read the Drive response. Please try again.")
  }
}
