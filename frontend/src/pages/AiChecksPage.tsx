import { useSearchParams } from 'react-router-dom'
import { PageHeader, Tabs } from '../components/ui'
import { W } from '../lib/wording'
import FairnessPage from './FairnessPage'
import ResponsibleAiPage from './ResponsibleAiPage'

type Tab = 'checks' | 'fairness'

/** The two "can we trust the AI" views on one page, as tabs. The tab lives in the URL (?tab=fairness). */
export default function AiChecksPage() {
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'fairness' ? 'fairness' : 'checks'
  const setTab = (t: Tab) => setParams((p) => {
    const next = new URLSearchParams(p)
    if (t === 'checks') next.delete('tab')
    else next.set('tab', t)
    return next
  }, { replace: true })

  return (
    <div className="space-y-6">
      <PageHeader
        title={W.aiChecks}
        description={tab === 'checks'
          ? 'How well the AI is behaving: are its ideas usable, do its messages stick to the facts, and do personal details stay private. Green means on target.'
          : 'Whether the changes the AI suggests fall evenly on every group of drivers. 1.0 = fair; above 1.25 means a group carries noticeably more than its share.'}
      />
      <Tabs<Tab>
        tabs={[{ id: 'checks', label: 'Checks' }, { id: 'fairness', label: 'Fairness' }]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'checks' ? <ResponsibleAiPage /> : <FairnessPage />}
    </div>
  )
}
