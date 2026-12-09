import type { KeyValue } from '../../lib/audit'

export function KeyValues({ lines }: { lines: KeyValue[] }) {
  if (lines.length === 0) return <p className="text-xs text-gray-500">No details.</p>
  return (
    <dl className="mt-1 grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-0.5 text-xs">
      {lines.map((l, i) => (
        <div key={i} className="contents">
          <dt className="text-gray-500" style={{ paddingLeft: `${l.depth * 12}px` }}>{l.key}</dt>
          <dd className="break-words text-gray-800">{l.value}</dd>
        </div>
      ))}
    </dl>
  )
}
