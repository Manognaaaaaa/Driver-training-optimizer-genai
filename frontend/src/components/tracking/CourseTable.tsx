import { useNavigate } from 'react-router-dom'
import { flashClass, useChangedRows } from '../../hooks/useChangedRows'
import { Table, TBody, TD, TH, THead, TR, cn } from '../ui'
import { formatPercent } from '../../lib/format'
import { hitChance } from '../../lib/risk'
import type { CourseRow } from '../../lib/tracking'
import { RiskBadge, ShortfallLabel } from './Badges'
import { ProgressBar } from './ProgressBar'

/** One row per course: progress, year-end forecast, chance of hitting the target and risk. */
export function CourseTable({ rows }: { rows: CourseRow[] }) {
  const navigate = useNavigate()
  const flash = useChangedRows(rows, (r) => r.course_id, (r) => `${r.attended}|${Math.round(r.projected)}|${r.risk_level}|${r.alert_status}`)
  return (
    <>
    <Table>
      <THead>
        <tr>
          <TH>Course</TH>
          <TH>Progress</TH>
          <TH numeric>Forecast for 31 Dec</TH>
          <TH numeric>Chance to hit target</TH>
          <TH>Risk</TH>
          <TH>Main problem</TH>
        </tr>
      </THead>
      <TBody>
        {rows.map((r) => (
          <TR key={r.course_id} className={cn('cursor-pointer', flashClass(flash, r.course_id))} onClick={() => navigate(`/courses/${r.course_id}`)}>
            <TD>
              <div className="font-medium text-gray-900">{r.name}</div>
            </TD>
            <TD><ProgressBar attended={r.attended} target={r.target} pace={r.pace} /></TD>
            <TD numeric>
              {r.risk_level === 'insufficient_data' ? (
                <span className="text-gray-500">Not enough data yet</span>
              ) : (
                <>
                  <div className="font-medium">{Math.round(r.projected)}</div>
                  <div className="text-xs text-gray-500">{Math.round(r.low)} to {Math.round(r.high)}</div>
                </>
              )}
            </TD>
            <TD numeric>
              <div className="font-medium">{formatPercent(r.p_hit)}</div>
              <div className="text-xs text-gray-500">{hitChance(r.p_hit)}</div>
            </TD>
            <TD><RiskBadge level={r.risk_level} /></TD>
            <TD><ShortfallLabel type={r.shortfall_type} /></TD>
          </TR>
        ))}
      </TBody>
    </Table>
    {rows.length === 0 && <p className="py-4 text-center text-sm text-gray-500">No courses yet. Reset the simulation on the Simulation page to load the starting data.</p>}
    </>
  )
}
