import { EmptyState } from './ui'
import { PageHeader } from './PageHeader'

// Used by pages that are not built yet. Each one says which phase fills it in.
export function PlaceholderPage({ title, description, phase }: { title: string; description: string; phase: string }) {
  return (
    <div>
      <PageHeader title={title} description={description} />
      <EmptyState title="Not built yet" message={`This page is added in ${phase}.`} />
    </div>
  )
}
