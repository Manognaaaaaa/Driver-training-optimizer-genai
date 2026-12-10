import { useState } from 'react'
import { PageHeader } from '../components/PageHeader'
import { Tabs } from '../components/ui'
import { CoursesTab } from './master/CoursesTab'
import { DriversTab } from './master/DriversTab'
import { RoomsTab } from './master/RoomsTab'
import { SessionsTab } from './master/SessionsTab'
import { TrainersTab } from './master/TrainersTab'
import { W } from '../lib/wording'

type TabId = 'drivers' | 'trainers' | 'rooms' | 'courses' | 'sessions'

const TABS: { id: TabId; label: string }[] = [
  { id: 'drivers', label: 'Drivers' },
  { id: 'trainers', label: 'Trainers' },
  { id: 'rooms', label: 'Rooms' },
  { id: 'courses', label: 'Courses' },
  { id: 'sessions', label: 'Sessions' },
]

export default function MasterDataPage() {
  const [tab, setTab] = useState<TabId>('drivers')
  return (
    <div>
      <PageHeader title={W.people} description="The drivers, trainers, rooms, courses and sessions the app schedules with. Pick a tab to look something up or change it; every change is kept in the activity history." />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'drivers' && <DriversTab />}
      {tab === 'trainers' && <TrainersTab />}
      {tab === 'rooms' && <RoomsTab />}
      {tab === 'courses' && <CoursesTab />}
      {tab === 'sessions' && <SessionsTab />}
    </div>
  )
}
