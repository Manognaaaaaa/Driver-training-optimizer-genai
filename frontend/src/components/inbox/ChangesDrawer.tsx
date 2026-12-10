import { ArrowRightLeft, CalendarPlus, UserPlus } from 'lucide-react'
import { actionText, type RankedPlan } from '../../lib/inbox'
import { groupByDay, optionTitle } from '../../lib/options'
import { Drawer } from '../ui'

const ICONS = { add_session: CalendarPlus, enroll_driver: UserPlus, move_driver: ArrowRightLeft }

/** Every change an option makes, grouped by the day of the session, each as one sentence. */
export function ChangesDrawer({ plan, onClose }: { plan: RankedPlan | null; onClose: () => void }) {
  const groups = plan ? groupByDay(plan.actions) : []
  return (
    <Drawer open={plan !== null} onClose={onClose}
      title={plan ? `Every change: ${optionTitle(plan.tag, plan.rank)}` : 'Every change'}
      subtitle={plan ? `${plan.actions.length} change${plan.actions.length === 1 ? '' : 's'}, by day. Nothing happens until you use this option.` : undefined}>
      <div className="space-y-5" data-testid="changes-by-day">
        {groups.map((g) => (
          <section key={g.day} aria-labelledby={`day-${g.day}`}>
            <h3 id={`day-${g.day}`} className="sticky top-0 bg-white py-1 text-small font-semibold text-gray-900">{g.day}</h3>
            <ul className="mt-1 space-y-1.5">
              {g.actions.map((a, i) => {
                const Icon = ICONS[a.type]
                return (
                  <li key={i} className="flex items-start gap-2 text-small text-gray-800">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                    <span>{actionText(a)}.</span>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </Drawer>
  )
}
