import { components as Anti } from "@antispace/sdk"
import telegram from "../ai"

export default async function widget({ action, values = {} }: { action?: string, values?: Record<string, string> }) {
  const result = action === "today" || action === "sent" ? await telegram({
    name: "telegram_" + action,
    parameters: { snapshot: values.snapshot, userId: values.userId?.trim() || undefined, timeZone: values.timeZone?.trim() || "UTC" },
  }) : undefined
  const page = result?.success ? result.results : undefined
  return (
    <Anti.Column spacing="medium">
      <Anti.Text type="heading2">Telegram · Export recap</Anti.Text>
      <Anti.Text>Only share redacted excerpts with this host. No live sync.</Anti.Text>
      <Anti.Textarea name="snapshot" placeholder="Telegram Desktop chat JSON" width="full" />
      <Anti.Input name="userId" placeholder="Your numeric user ID" width="full" />
      <Anti.Input name="timeZone" placeholder="Time zone, e.g. Asia/Tokyo (default UTC)" width="full" />
      <Anti.Row>
        <Anti.Button action="today" text="Received today" />
        <Anti.Button action="sent" text="Recently sent" type="secondary" />
      </Anti.Row>
      {result && !result.success && <Anti.Text type="negative">{result.message}</Anti.Text>}
      {page && <Anti.Text>{page.receivedToday} received on {page.today} · {page.timeZone}</Anti.Text>}
      {page?.latestInExport && <Anti.Text type="dim">Latest included message {page.latestInExport}</Anti.Text>}
      {page && page.skipped > 0 && <Anti.Text type="dim">{page.skipped} service or unsupported entries skipped.</Anti.Text>}
      {page && !page.items.length && <Anti.Text>No matching messages in this excerpt.</Anti.Text>}
      {page?.items.map((item, i) => (
        <Anti.Column key={i} type="border" padding="small">
          <Anti.Text weight="bold">{item.chat} · {item.sender}</Anti.Text>
          <Anti.Text>{item.excerpt || (item.media ?? "Non-text message")}</Anti.Text>
          <Anti.Text type="dim">{item.at}</Anti.Text>
        </Anti.Column>
      ))}
      {page?.nextOffset && <Anti.Text type="dim">Showing ten of {page.total}. Continue with the AI action.</Anti.Text>}
    </Anti.Column>
  )
}
