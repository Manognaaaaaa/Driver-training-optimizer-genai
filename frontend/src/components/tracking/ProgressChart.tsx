import { Area, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { shortDate, todayWeek, withForecast } from '../../lib/chart'
import type { SeriesPoint } from '../../lib/tracking'

interface Props {
  series: SeriesPoint[]
  target: number
  forecast?: { attended: number; projected: number; low: number; high: number; now: string }
  height?: number
  /** Draw a "Today" line at this demo date. */
  today?: string
  /** Legend names; defaults suit one course. */
  names?: { band?: string; expected?: string }
}

/** Cumulative completions against the target pace, with an optional forecast band to 31 Dec. */
export function ProgressChart({ series, target, forecast, height = 280, today, names }: Props) {
  const data = withForecast(series, forecast)
  const todayX = today ? todayWeek(series, today) : null
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
        <CartesianGrid stroke="#e5e7eb" vertical={false} />
        <XAxis dataKey="week_end" tickFormatter={shortDate} minTickGap={40} tick={{ fontSize: 12, fill: '#6b7280' }} />
        <YAxis tick={{ fontSize: 12, fill: '#6b7280' }} width={44} allowDecimals={false} />
        <Tooltip
          labelFormatter={(v) => `Week ending ${shortDate(String(v))}`}
          formatter={(value, name) => {
            if (Array.isArray(value)) return [`${Math.round(Number(value[0]))} to ${Math.round(Number(value[1]))}`, name]
            return [Math.round(Number(value)), name]
          }}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <ReferenceLine y={target} stroke="#9ca3af" strokeDasharray="2 4" label={{ value: 'Target', position: 'insideTopLeft', fontSize: 11, fill: '#6b7280' }} />
        {todayX && <ReferenceLine x={todayX} stroke="#374151" strokeWidth={1.5} label={{ value: 'Today', position: 'insideTopRight', fontSize: 11, fill: '#374151' }} />}
        {forecast && <Area dataKey="band" name={names?.band ?? 'Likely range (90%)'} fill="#c7d2fe" stroke="none" fillOpacity={0.6} isAnimationActive={false} />}
        <Line dataKey="pace" name="Target pace" stroke="#9ca3af" strokeDasharray="5 4" dot={false} isAnimationActive={false} />
        {forecast && <Line dataKey="forecast" name={names?.expected ?? 'Expected'} stroke="#6366f1" strokeDasharray="4 3" dot={false} isAnimationActive={false} />}
        <Line dataKey="actual" name="Completed" stroke="#4f46e5" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}
