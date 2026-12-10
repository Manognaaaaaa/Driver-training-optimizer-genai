// /ui-kit: every building block in every state, so the team can check the look in one place.
// Not in the sidebar. Uses no data from the API.
import { BookOpen, CalendarDays, CircleCheck, Plus, Search, Send, Trash2, Users } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import {
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  ChanceMeter,
  Checkbox,
  CourseDot,
  courseAccent,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  HelpTip,
  Input,
  LoadingState,
  PageHeader,
  ProgressRing,
  Select,
  Skeleton,
  SkeletonCard,
  SkeletonChart,
  SkeletonTable,
  StatTile,
  StatusPill,
  STATUS_KEYS,
  StepBar,
  Tabs,
  type Column,
} from '../components/ui'

function Section({ id, title, note, children }: { id: string; title: string; note?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 space-y-4">
      <div>
        <h2 className="text-section text-gray-900">{title}</h2>
        {note && <p className="text-small text-gray-600">{note}</p>}
      </div>
      {children}
    </section>
  )
}

function Label({ children }: { children: ReactNode }) {
  return <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{children}</p>
}

// Full class names, so Tailwind sees them (it does not build class names put together at run time).
const BRAND = [
  ['50', 'bg-brand-50'], ['100', 'bg-brand-100'], ['200', 'bg-brand-200'], ['300', 'bg-brand-300'], ['400', 'bg-brand-400'],
  ['500', 'bg-brand-500'], ['600', 'bg-brand-600'], ['700', 'bg-brand-700'], ['800', 'bg-brand-800'], ['900', 'bg-brand-900'],
] as const
const STATUS_SWATCHES = [
  ['ok', 'On track', 'bg-ok', 'bg-ok-soft'],
  ['watch', 'Watch', 'bg-watch', 'bg-watch-soft'],
  ['behind', 'Behind', 'bg-behind', 'bg-behind-soft'],
  ['info', 'Info', 'bg-info', 'bg-info-soft'],
  ['done', 'Done or inactive', 'bg-done', 'bg-done-soft'],
] as const
const COURSES = ['Defensive Driving', 'First Aid', 'Fuel Efficiency', 'EV Handling', 'Hazmat Awareness', 'Customer Service']

interface Row { id: number; course: string; done: number; target: number; chance: number }
const ROWS: Row[] = [
  { id: 2, course: 'First Aid', done: 60, target: 260, chance: 0 },
  { id: 3, course: 'Fuel Efficiency', done: 47, target: 140, chance: 0.91 },
  { id: 5, course: 'Hazmat Awareness', done: 39, target: 98, chance: 0.66 },
]
const COLUMNS: Column<Row>[] = [
  { header: 'Course', cell: (r) => <span className="inline-flex items-center gap-2 font-medium text-gray-900"><CourseDot course={r.id} />{r.course}</span> },
  { header: 'Done', numeric: true, cell: (r) => r.done },
  { header: 'Target', numeric: true, cell: (r) => r.target },
  { header: 'Chance', numeric: true, cell: (r) => `${Math.round(r.chance * 100)}%` },
  { header: 'Status', cell: (r) => <StatusPill size="sm" status={r.chance < 0.5 ? 'behind' : r.chance <= 0.8 ? 'watch' : 'on_track'} /> },
]

const NAV = [
  ['tokens', 'Colours and type'], ['buttons', 'Buttons'], ['status', 'Status pills'], ['stats', 'Numbers'],
  ['chance', 'Chance meter'], ['steps', 'Steps'], ['callouts', 'Callouts'], ['help', 'Help tips'],
  ['tables', 'Tables'], ['cards', 'Cards and forms'], ['empty', 'Empty and error'], ['loading', 'Loading'],
] as const

export default function UiKitPage() {
  const [tab, setTab] = useState<'one' | 'two' | 'three'>('one')
  const [clicked, setClicked] = useState<string | null>(null)
  return (
    <div className="mx-auto max-w-6xl space-y-12 pb-16">
      <PageHeader
        title="UI kit"
        description="Every building block of the app in every state, in one place. This page is for the team and is not in the menu."
        action={<Button icon={<Plus />}>Primary action</Button>}
        help={{ href: '#tokens', label: 'How to use' }}
      />

      <nav aria-label="UI kit sections" className="flex flex-wrap gap-2">
        {NAV.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="rounded-full bg-white px-3 py-1 text-small font-medium text-gray-700 ring-1 ring-gray-900/10 hover:bg-brand-50 hover:text-brand-800">
            {label}
          </a>
        ))}
      </nav>

      <Section id="tokens" title="Colours and type" note="Colours and sizes live in src/index.css as CSS variables.">
        <Card><CardBody className="space-y-6">
          <div>
            <Label>Brand (deep teal)</Label>
            <div className="grid grid-cols-10 gap-2">
              {BRAND.map(([s, bg]) => (
                <div key={s} className="space-y-1 text-center">
                  <div className={`h-12 rounded-lg ring-1 ring-gray-900/5 ${bg}`} />
                  <span className="text-xs text-gray-600">{s}</span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <Label>Status</Label>
            <div className="grid grid-cols-5 gap-3">
              {STATUS_SWATCHES.map(([key, label, solid, soft]) => (
                <div key={key} className={`rounded-lg p-3 ${soft}`}>
                  <div className={`h-6 w-6 rounded-full ${solid}`} />
                  <p className="mt-2 text-small font-medium text-gray-900">{label}</p>
                  <p className="text-xs text-gray-600">{key}</p>
                </div>
              ))}
            </div>
          </div>
          <div>
            <Label>Course accents</Label>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              {COURSES.map((c, i) => (
                <span key={c} className="inline-flex items-center gap-2 text-sm text-gray-800"><CourseDot course={i + 1} />{c}</span>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-3 gap-3">
              {COURSES.slice(0, 3).map((c, i) => (
                <div key={c} className={`rounded-lg border-l-4 bg-gray-50 px-3 py-2 text-sm ${courseAccent(i + 1).border}`}>{c} (left border)</div>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Label>Type</Label>
            <p className="text-title">Page title, 24 semibold</p>
            <p className="text-section">Section title, 18 semibold</p>
            <p className="text-body">Body text, 15. Inter, with tabular figures for numbers: 1,058 · 260 · 43%</p>
            <p className="text-small text-gray-600">Small text, 13, for captions and details</p>
            <p className="text-xs text-gray-600">Smallest allowed, 12</p>
          </div>
        </CardBody></Card>
      </Section>

      <Section id="buttons" title="Buttons" note="One primary per screen. Secondary for other real actions, ghost for small ones, danger for removing things.">
        <Card><CardBody className="space-y-5">
          {(['primary', 'secondary', 'ghost', 'danger'] as const).map((v) => (
            <div key={v} className="flex flex-wrap items-center gap-3">
              <span className="w-24 text-small text-gray-600">{v}</span>
              <Button variant={v} size="sm">Small</Button>
              <Button variant={v}>Medium</Button>
              <Button variant={v} size="lg">Large</Button>
              <Button variant={v} icon={v === 'danger' ? <Trash2 /> : <Send />}>With icon</Button>
              <Button variant={v} loading>Saving...</Button>
              <Button variant={v} disabled>Disabled</Button>
            </div>
          ))}
        </CardBody></Card>
      </Section>

      <Section id="status" title="Status pills" note="One pill for every status. The colour and icon are fixed; only the words can change.">
        <Card><CardBody className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {STATUS_KEYS.map((k) => <StatusPill key={k} status={k} />)}
          </div>
          <div className="flex flex-wrap gap-2">
            {STATUS_KEYS.map((k) => <StatusPill key={k} status={k} size="sm" />)}
          </div>
          <div className="flex flex-wrap gap-2 border-t border-gray-100 pt-4">
            <span className="text-small text-gray-600">Older plain badges, still used by pages until they are redone:</span>
            {(['neutral', 'accent', 'success', 'warning', 'danger'] as const).map((t) => <Badge key={t} tone={t}>{t}</Badge>)}
          </div>
        </CardBody></Card>
      </Section>

      <Section id="stats" title="Numbers" note="Big numbers count up once when they first appear. Rings fill once.">
        <div className="grid grid-cols-4 gap-4">
          <StatTile label="Completed this year" value={457} detail="of 1,058 needed by 31 Dec" icon={<CircleCheck />} />
          <StatTile label="Courses behind" value={1} detail="First Aid needs an option" tone="behind" icon={<BookOpen />} />
          <StatTile label="Worth a look" value={2} detail="Up 1 since last week" tone="watch" icon={<CalendarDays />} />
          <StatTile label="Show-up" value={82} format={(v) => `${Math.round(v)}%`} detail="72% across all courses" tone="ok" icon={<Users />} />
        </div>
        <Card><CardBody className="flex flex-wrap items-end gap-10">
          <ProgressRing value={60} target={260} tone="behind" caption="60 of 260" />
          <ProgressRing value={47} target={140} tone="watch" caption="47 of 140" />
          <ProgressRing value={129} target={200} tone="ok" caption="129 of 200" />
          <ProgressRing value={140} target={140} tone="ok" caption="Target met" />
          <ProgressRing value={0} target={98} tone="done" caption="Not started" />
          <ProgressRing value={82} target={120} size={56} caption="Small" />
        </CardBody></Card>
      </Section>

      <Section id="chance" title="Chance meter" note="Red under 50%, amber 50 to 80%, green over 80%. The dark marker is now, the bar is after the option.">
        <Card><CardBody className="grid grid-cols-2 gap-x-10 gap-y-6">
          <ChanceMeter after={0.12} />
          <ChanceMeter after={0.65} />
          <ChanceMeter after={0.93} />
          <ChanceMeter before={0.05} after={0.91} label="With this option" />
          <ChanceMeter before={0.05} after={0.54} label="With this option" />
          <ChanceMeter before={0} after={0} label="With this option" />
        </CardBody></Card>
      </Section>

      <Section id="steps" title="Steps">
        <Card><CardBody className="space-y-8">
          {[0, 2, 4].map((current) => (
            <StepBar
              key={current}
              current={current}
              steps={[
                { label: 'Problem found', hint: 'At this pace the course will miss its target.' },
                { label: 'Finding options', hint: 'This takes about half a minute.' },
                { label: 'Your decision', hint: 'Compare the options and choose one.' },
                { label: 'Schedule changed' },
              ]}
            />
          ))}
        </CardBody></Card>
      </Section>

      <Section id="callouts" title="Callouts">
        <div className="space-y-3">
          <Callout tone="info" title="The expected totals update every Saturday">Using an option updates this course's expected total straight away.</Callout>
          <Callout tone="success" title="Option in use" action={<Button variant="secondary" size="sm">See the calendar</Button>}>3 sessions added and 41 drivers booked.</Callout>
          <Callout tone="warning" title="Ahmed Saleh is off on Tue 26 May">No sessions are affected, but he cannot be given new ones that day.</Callout>
          <Callout tone="danger" title="This option can no longer be used" action={<Button size="sm">Find new options</Button>}>A session it uses was cancelled after the option was made.</Callout>
        </div>
      </Section>

      <Section id="help" title="Help tips" note="Hover, focus with Tab, or tap the ?. Escape closes.">
        <Card><CardBody className="flex flex-wrap items-center gap-8 text-body">
          <span className="inline-flex items-center gap-2">Chance to hit the target <HelpTip label="What is the chance to hit the target?">How likely this course is to reach its yearly target by 31 Dec, if nothing changes.</HelpTip></span>
          <span className="inline-flex items-center gap-2">Show-up <HelpTip label="What is show-up?">Out of every 100 drivers booked, how many came to their session.</HelpTip></span>
        </CardBody></Card>
      </Section>

      <Section id="tables" title="Tables" note="No stripes, hover on rows, numbers on the right, sticky header when the table scrolls. Rows that open something take keyboard focus.">
        <DataTable
          columns={COLUMNS}
          rows={ROWS}
          rowKey={(r) => r.id}
          onRowClick={(r) => setClicked(r.course)}
          rowLabel={(r) => `Open ${r.course}`}
          caption="Example courses"
        />
        <p className="text-small text-gray-600" aria-live="polite">{clicked ? `You opened ${clicked}.` : 'Click a row, or Tab to it and press Enter.'}</p>
        <div className="grid grid-cols-2 gap-4">
          <div><Label>Scrolling, sticky header</Label><DataTable columns={COLUMNS.slice(0, 3)} rows={[...ROWS, ...ROWS, ...ROWS].map((r, i) => ({ ...r, id: i }))} rowKey={(r) => r.id} maxHeight="max-h-56" /></div>
          <div><Label>Empty</Label><DataTable columns={COLUMNS} rows={[]} rowKey={(r) => r.id} empty={{ title: 'No courses match', message: 'Try a different search.', icon: <Search /> }} /></div>
        </div>
        <div><Label>Loading</Label><DataTable columns={COLUMNS} rows={undefined} rowKey={(r) => r.id} loading /></div>
      </Section>

      <Section id="cards" title="Cards, tabs and forms">
        <Card>
          <CardHeader title="Card with an icon" description="A short line under the title." icon={<CalendarDays />} actions={<Button variant="secondary" size="sm">Action</Button>} />
          <CardBody className="space-y-5">
            <Tabs tabs={[{ id: 'one', label: 'Drivers' }, { id: 'two', label: 'Trainers' }, { id: 'three', label: 'Rooms' }]} value={tab} onChange={setTab} />
            <div className="grid grid-cols-3 gap-4">
              <Field label="Full name"><Input placeholder="For example: Ahmed Saleh" /></Field>
              <Field label="Depot" hint="Where the driver starts their shift."><Select><option>Al Quoz</option><option>Jebel Ali</option></Select></Field>
              <Field label="Disabled"><Input disabled value="Cannot change" /></Field>
            </div>
            <Checkbox label="Active" defaultChecked />
          </CardBody>
        </Card>
      </Section>

      <Section id="empty" title="Empty and error states">
        <div className="grid grid-cols-2 gap-4">
          <EmptyState title="Nothing needs you right now" message="When a course falls behind, it shows up here." action={<Button variant="secondary">See all courses</Button>} />
          <EmptyState icon={<CalendarDays />} title="No First Aid sessions this week" message="The next one is on Tue 2 Jun." action={<Button variant="secondary">Go to Tue 2 Jun</Button>} />
        </div>
        <ErrorState title="Could not load the courses" message="The server did not answer. Check your connection and try again." onRetry={() => {}} />
      </Section>

      <Section id="loading" title="Loading" note="Grey shapes in place of content, instead of a lone spinner.">
        <div className="grid grid-cols-3 gap-4">
          <SkeletonCard />
          <SkeletonCard />
          <Card><CardBody><LoadingState message="Loading the courses..." /></CardBody></Card>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <SkeletonChart />
          <SkeletonTable rows={4} />
        </div>
        <div className="flex items-center gap-3"><Skeleton className="h-10 w-10 rounded-full" /><Skeleton className="h-4 w-48" /></div>
      </Section>
    </div>
  )
}
