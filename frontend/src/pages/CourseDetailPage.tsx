import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { SessionDrawer } from '../components/sessions/SessionDrawer'
import { SessionForm } from '../components/sessions/SessionForm'
import { AlertStatusBadge, RiskBadge, ShortfallLabel } from '../components/tracking/Badges'
import { ProgressChart } from '../components/tracking/ProgressChart'
import { StatCard } from '../components/tracking/StatCard'
import { Card, CardBody, CardHeader, ErrorState, FillBar, LoadingState, Table, TBody, TD, TH, THead, TR } from '../components/ui'
import { formatDate, formatDateTime, formatPercent } from '../lib/format'
import { reasonText } from '../lib/reasons'
import { SHORTFALL_HELP, hitChance } from '../lib/risk'
import type { TrainingSession } from '../lib/resources'
import { useCourseDetail } from '../lib/tracking'
import { W } from '../lib/wording'

export default function CourseDetailPage() {
  const id = Number(useParams().id)
  const { data: c, isPending, isError, error, refetch } = useCourseDetail(id)
  const [openId, setOpenId] = useState<number | null>(null)
  const [editing, setEditing] = useState<TrainingSession | null>(null)

  if (isPending) return <LoadingState message="Loading the course..." />
  if (isError) return <ErrorState title="Could not load the course" message={error.message} onRetry={() => refetch()} />

  const early = c.risk_level === 'insufficient_data'
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ to: '/courses', label: 'All courses' }}
        title={c.name}
        description={`${c.attended} of ${c.target} completions this year. See how the course is doing and whether it needs action.`}
        actions={<RiskBadge level={c.risk_level} />}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Expected by 31 Dec" value={early ? '-' : Math.round(c.projected)} hint={early ? 'Not enough sessions yet' : `90% range ${Math.round(c.low)} to ${Math.round(c.high)}`} />
        <StatCard label="Chance to hit target" value={formatPercent(c.p_hit)} hint={hitChance(c.p_hit)} tone={c.risk_level === 'high' ? 'danger' : c.risk_level === 'medium' ? 'warning' : undefined} />
        <StatCard label="Show-up" value={formatPercent(c.show_up)} hint={`${formatPercent(c.fleet_show_up)} across all courses`} />
        <StatCard label="Left this year" value={`${c.booked_future + c.free_future} seats`} hint={`${c.booked_future} booked, ${c.free_future} free. ${c.pool_left} eligible drivers still to do it.`} />
      </div>

      <Card>
        <CardHeader title="Completions over the year" description="Completed so far, the pace needed to meet the target, and the likely range to 31 Dec." />
        <CardBody>
          <ProgressChart
            series={c.series}
            target={c.target}
            forecast={early ? undefined : { attended: c.attended, projected: c.projected, low: c.low, high: c.high, now: c.now }}
          />
        </CardBody>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Why" />
          <CardBody>
            {c.shortfall_type && (
              <p className="mb-3 text-sm">
                <span className="font-medium">Main problem: <ShortfallLabel type={c.shortfall_type} />.</span>{' '}
                <span className="text-gray-600">{SHORTFALL_HELP[c.shortfall_type]}</span>
              </p>
            )}
            {c.reasons.length === 0 ? (
              <p className="text-sm text-gray-500">Nothing stands out. The course is on track.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
                {c.reasons.map((r, i) => <li key={i}>{reasonText(r)}</li>)}
              </ul>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={W.problem} />
          <CardBody className="text-sm">
            {c.alert ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <AlertStatusBadge status={c.alert.status} />
                  <span className="text-gray-600">Opened {formatDate(c.alert.opened_at)}, updated {formatDate(c.alert.updated_at)}</span>
                </div>
                {c.alert.stale && <p className="text-amber-700">The numbers have changed a lot since the options were made.</p>}
                <Link to={`/action-needed?id=${c.alert.id}`} className="text-indigo-700 hover:underline">Open the problem</Link>
              </div>
            ) : (
              <p className="text-gray-500">Nothing needs action on this course.</p>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Upcoming sessions" description={`${c.future_sessions} scheduled from today. Click one to see who is booked.`} />
        <CardBody className="p-0">
          {c.upcoming.length === 0 ? (
            <p className="p-4 text-sm text-gray-500">No sessions are scheduled for the rest of the year.</p>
          ) : (
            <Table>
              <THead>
                <tr><TH>When</TH><TH>Trainer</TH><TH>Room</TH><TH className="w-48">Seats</TH></tr>
              </THead>
              <TBody>
                {c.upcoming.map((s) => (
                  <TR key={s.id} className="cursor-pointer" onClick={() => setOpenId(s.id)}>
                    <TD className="whitespace-nowrap">{formatDateTime(s.start)}</TD>
                    <TD>{s.trainer_name}</TD>
                    <TD>{s.room_name}</TD>
                    <TD><FillBar booked={s.booked} capacity={s.capacity} status={s.status} /></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardBody>
      </Card>
      <SessionDrawer id={openId} onClose={() => setOpenId(null)} onEdit={(s) => setEditing(s)} />
      {editing && <SessionForm session={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
