import { Link } from 'react-router-dom'
import { useAttention } from '../../lib/attention'
import { Card, CardBody, CardHeader, ErrorState, cn } from '../ui'
import { UpdatedAt } from '../ui/UpdatedAt'

const BAR = { danger: 'bg-red-500', warning: 'bg-amber-500', accent: 'bg-indigo-500' }

/** Top of the Dashboard: what a trainer should do now, each one click away. */
export function NeedsAttention() {
  const a = useAttention()
  if (a.isError) return <ErrorState title="Could not load what needs your attention" message="Check that the server is running." onRetry={a.refetch} />
  return (
    <Card>
      <CardHeader
        title="Needs your attention"
        description={a.isPending ? 'Checking...' : a.items.length === 0
          ? 'Nothing is waiting for you. A course shows up here when it starts to fall behind.'
          : `${a.items.length} thing${a.items.length === 1 ? '' : 's'} waiting, most urgent first.`}
        actions={<UpdatedAt at={a.updatedAt} />}
      />
      {a.items.length > 0 && (
        <ul className="divide-y divide-gray-100">
          {a.items.map((item) => (
            <li key={item.key}>
              <Link to={item.to}
                className="group flex items-center gap-4 px-4 py-3 hover:bg-gray-50 focus-visible:bg-gray-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600">
                <span className={cn('h-10 w-1 shrink-0 rounded-full', BAR[item.tone])} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-gray-900">{item.title}</span>
                  <span className="block truncate text-sm text-gray-600">{item.detail}</span>
                </span>
                <span className={cn('shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium',
                  item.kind === 'decide' ? 'bg-indigo-600 text-white group-hover:bg-indigo-700' : 'border border-gray-300 bg-white text-gray-800 group-hover:bg-gray-50')}>
                  {item.action}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {a.isPending && <CardBody className="text-sm text-gray-600">Loading...</CardBody>}
    </Card>
  )
}
