import { components as Anti } from "@antispace/sdk"
import review from "../ai"

export default async function widget({ action, values }: { action?: string, values?: Record<string, string> }) {
  const result = action === "review" && values
    ? await review({ name: "reddit_questions", parameters: { ...values, author: values.author || undefined } })
    : undefined
  const queue = result?.results
  return (
    <Anti.Column spacing="medium">
      <Anti.Text type="heading2">Reddit · Questions to revisit</Anti.Text>
      <Anti.Text type="dim">Use a thread you can share with this host. Only visible, direct replies count.</Anti.Text>
      <Anti.Textarea name="snapshot" placeholder="Paste the saved thread JSON" width="full" />
      <Anti.Input name="author" placeholder="u/handle (defaults to original poster)" />
      <Anti.Button text="Find questions" action="review" />
      {result?.message && <Anti.Text type="negative">{result.message}</Anti.Text>}
      {queue && <Anti.Text>{queue.withoutDirectReply} of {queue.questions} questions lack a direct reply from u/{queue.author}. Showing {queue.items.length}. Unloaded branches: {queue.omittedBranches}.</Anti.Text>}
      {queue?.items.map(row => (
        <Anti.Column key={row.id} type="border" padding="small">
          <Anti.Link text={"u/" + row.author + " · " + row.id} href={row.url} />
          <Anti.Text>{row.excerpt}</Anti.Text>
        </Anti.Column>
      ))}
    </Anti.Column>
  )
}
