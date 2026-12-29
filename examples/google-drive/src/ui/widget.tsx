import { components as Anti } from "@antispace/sdk"
import drive from "../ai"
import { mime } from "../manifest"

export default async function widget({ action, values = {} }: { action?: string, values?: Record<string, string> }) {
  const prefix = values.prefix?.trim()
  const result = action === "list" ? await drive({
    name: prefix ? "drive_find" : "drive_recent",
    parameters: { prefix, kind: values.kind || undefined },
  }) : undefined
  const page = result?.success ? result.results : undefined
  return (
    <Anti.Column spacing="medium">
      <Anti.Text type="heading2">Google Drive · Public folder</Anti.Text>
      <Anti.Input name="prefix" placeholder="Filename starts with (optional)" width="full" />
      <Anti.Select name="kind" width="full">
        <Anti.SelectOption value="" label="All file types" />
        {Object.keys(mime).map(kind => <Anti.SelectOption key={kind} value={kind} label={kind} />)}
      </Anti.Select>
      <Anti.Button text="Show recent matches" action="list" />
      {result && !result.success && <Anti.Text type="negative">{result.message}</Anti.Text>}
      {page?.incomplete && <Anti.Text type="dim">Drive returned partial results.</Anti.Text>}
      {page && !page.items.length && <Anti.Text>No items on this page.</Anti.Text>}
      {page?.items.map(item => (
        <Anti.Column key={item.url} type="border" padding="small">
          <Anti.Link text={item.name} href={item.url} />
          <Anti.Text type="dim">{item.modifiedTime.slice(0, 10)} UTC · {item.mimeType}</Anti.Text>
        </Anti.Column>
      ))}
      {page?.nextCursor && <Anti.Text type="dim">More pages available through the Drive AI actions.</Anti.Text>}
    </Anti.Column>
  )
}
