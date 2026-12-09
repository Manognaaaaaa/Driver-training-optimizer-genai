import { LoadingState } from '../../components/ui'
import { formatDateTime } from '../../lib/format'
import { useList, type Params, type TrainingSession } from '../../lib/resources'
import { useSimState } from '../../lib/sim'
import { Empty, Section } from './shared'

/** The next scheduled sessions matching `filter` (for example a room or course), from sim now. */
export function UpcomingSessions({ filter, show }: { filter: Params; show: 'course' | 'room' | 'trainer' }) {
  const { data: sim } = useSimState()
  const { data, isPending, isError } = useList<TrainingSession>(
    'sessions',
    { ...filter, status: 'scheduled', start: sim?.now, limit: 10 },
    sim !== undefined,
  )
  return (
    <Section title={data ? `Upcoming sessions (${data.total})` : 'Upcoming sessions'}>
      {isPending ? (
        <LoadingState />
      ) : isError ? (
        <Empty text="Could not load the upcoming sessions. Try again in a moment." />
      ) : !data || data.items.length === 0 ? (
        <Empty text="No upcoming sessions." />
      ) : (
        <ul className="divide-y divide-gray-100 text-sm">
          {data.items.map((s) => (
            <li key={s.id} className="flex justify-between gap-3 py-1.5">
              <span>{show === 'course' ? s.course_name : show === 'room' ? s.room_name : s.trainer_name}</span>
              <span className="whitespace-nowrap text-gray-600">
                {formatDateTime(s.start)} · {s.booked}/{s.capacity}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
