import { BookOpen, CalendarDays, DoorOpen, UserRound, Users, type LucideIcon } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { Tabs } from '../components/ui'
import { CoursesTab } from './master/CoursesTab'
import { DriversTab } from './master/DriversTab'
import { RoomsTab } from './master/RoomsTab'
import { SessionsTab } from './master/SessionsTab'
import { TrainersTab } from './master/TrainersTab'
import { W } from '../lib/wording'

type TabId = 'drivers' | 'trainers' | 'rooms' | 'courses' | 'sessions'

const TABS: { id: TabId; label: string; icon: LucideIcon }[] = [
  { id: 'drivers', label: 'Drivers', icon: Users },
  { id: 'trainers', label: 'Trainers', icon: UserRound },
  { id: 'rooms', label: 'Rooms', icon: DoorOpen },
  { id: 'courses', label: 'Courses', icon: BookOpen },
  { id: 'sessions', label: 'Sessions', icon: CalendarDays },
]
const IDS = TABS.map((t) => t.id)

export default function MasterDataPage() {
  // The tab lives in the link (?tab=trainers), so a tab can be shared or bookmarked.
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab') as TabId | null
  const tab: TabId = raw && IDS.includes(raw) ? raw : 'drivers'
  const setTab = (t: TabId) => setParams((p) => {
    const next = new URLSearchParams(p)
    if (t === 'drivers') next.delete('tab')
    else next.set('tab', t)
    return next
  }, { replace: true })
  return (
    <div>
      <PageHeader title={W.people} description="The drivers, trainers, rooms, courses and sessions the app schedules with. Look someone up, add a new driver, or change a record; every change is kept in the activity history." />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'drivers' && <DriversTab />}
      {tab === 'trainers' && <TrainersTab />}
      {tab === 'rooms' && <RoomsTab />}
      {tab === 'courses' && <CoursesTab />}
      {tab === 'sessions' && <SessionsTab />}
    </div>
  )
}
