import { lazy, Suspense, useState, type FormEvent } from 'react'
import { DEMO_BUDGET, TOPIC_MAX, TOPIC_MIN } from '../../shared/town'
import { postJob, skipAhead } from '../director'
import { explorer, useTown, type JobView } from '../store'
import { eth, title } from '../text'

const WalletPost = lazy(() => import('./WalletPost'))
const IDEAS = [
  'What limits solar farms in deserts today?',
  'Is atmospheric water harvesting cheaper than desalination?',
  'How do date palms survive salty groundwater?',
]

export function JobCard() {
  const view = useTown(s => s.view)
  const [minimised, setMinimised] = useState(false)
  if (view) return <Tracker view={view} minimised={minimised} setMinimised={setMinimised} />
  return <Composer />
}

function Composer() {
  const onSepolia = useTown(s => s.status.chain === 'sepolia')
  const chain = useTown(s => s.status.chain)
  const [topic, setTopic] = useState('')
  const [payer, setPayer] = useState<'guild' | 'wallet'>('guild')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const question = topic.trim()
  const ready = question.length >= TOPIC_MIN

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!ready) { setError('Write a question of at least a few words.'); return }
    setBusy(true); setError('')
    try { await postJob(question) } catch (err) { setError((err as Error).message) }
    setBusy(false)
  }
  return (
    <section className="card job" aria-label="Post a job">
      <h2>Post a research job</h2>
      <form onSubmit={submit}>
        <label htmlFor="topic">What should the agents find out?</label>
        <textarea id="topic" rows={3} maxLength={TOPIC_MAX} value={topic} placeholder={IDEAS[0]}
          onChange={e => { setTopic(e.target.value); setError('') }} />
        {!topic && <ul className="ideas">{IDEAS.map(idea =>
          <li key={idea}><button type="button" onClick={() => setTopic(idea)}>{idea}</button></li>)}</ul>}
        {onSepolia && (
          <fieldset>
            <legend>Who pays?</legend>
            <label><input type="radio" name="payer" checked={payer === 'guild'} onChange={() => setPayer('guild')} /> The guild's demo wallet</label>
            <label><input type="radio" name="payer" checked={payer === 'wallet'} onChange={() => setPayer('wallet')} /> My own wallet</label>
          </fieldset>
        )}
        {payer === 'wallet' && onSepolia
          ? <Suspense fallback={<p className="hint">Loading wallets</p>}><WalletPost topic={question} ready={ready} onError={setError} /></Suspense>
          : <>
              <button className="primary" disabled={busy}>{busy ? 'Posting' : 'Post job'}</button>
              <p className="hint">{chain === 'simulated'
                ? `Practice budget of ${eth(DEMO_BUDGET)}. No money moves: this town is not connected to a chain.`
                : `Budget of ${eth(DEMO_BUDGET)}, paid for you by the guild's demo wallet${chain === 'local' ? ' on a local test chain' : ''}.`}</p>
            </>}
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </section>
  )
}

const OUTCOME = { paid: 'Paid', refunded: 'Refunded', failed: 'Not started', stuck: 'Stopped' }

function Tracker({ view, minimised, setMinimised }: { view: JobView; minimised: boolean; setMinimised(v: boolean): void }) {
  const set = useTown(s => s.set)
  const { job, attempts, bids, round, paid, claims, rulings, outcome, txs, problems } = view
  const link = (kinds: string[]) => {
    const tx = txs.filter(t => kinds.includes(t.kind)).at(-1)
    if (!tx) return null
    return tx.chain === 'sepolia' && tx.hash
      ? <a href={explorer('tx', tx.hash)} target="_blank" rel="noreferrer">See transaction</a>
      : <small>{tx.chain === 'local' ? 'on the local chain' : 'simulated'}</small>
  }
  const leader = bids.length > 0 && [...bids].sort((a, b) => Number(BigInt(a.rounds[round]) - BigInt(b.rounds[round])))
  return (
    <section className="card job" aria-label="Current job" data-min={minimised || undefined}>
      <div className="job-head">
        <h2>{job.topic}</h2>
        <button className="quiet" onClick={() => setMinimised(!minimised)} aria-expanded={!minimised}>{minimised ? 'Show' : 'Hide'}</button>
      </div>
      <p className="now" role="status">{outcome && <b data-outcome={outcome}>{OUTCOME[outcome]}</b>} {view.now}</p>
      {!minimised && <>
        <ol className="track">
          {txs.some(t => t.kind === 'lock') || job.payer === 'visitor'
            ? <li><b>{eth(job.budget)} locked</b> {job.payer === 'visitor' ? <small>from your wallet</small> : link(['lock'])}</li> : null}
          {leader && (
            <li><b>Bids</b>
              <ul className="bids">{leader.map(b => <li key={b.agent}><span>{title(b.agent)}</span><span>{eth(b.rounds[round])}</span></li>)}</ul>
            </li>
          )}
          {attempts.map((a, i) => (
            <li key={i}>
              <b>{title(a.agent)}</b> {!a.brief ? 'is writing' : !a.verdict ? 'is with the judge' : <>scored <b data-pass={a.verdict.score >= 70}>{a.verdict.score}</b></>}
              {a.brief && <button className="link" onClick={() => set({ panel: { kind: 'brief', attempt: i } })}>Read the brief</button>}
            </li>
          ))}
          {paid && <li><b>{title(paid.agent)} paid {eth(paid.worker)}</b> {link(['settle'])}
            <small className="block">Judge {eth(paid.judge)}, guild {eth(paid.guild)}, {eth(paid.returned)} back to the poster</small></li>}
          {claims.length > 0 && <li><b>{claims.length} claims</b> {rulings.length ? `${rulings.filter(r => r.upheld).length} upheld` : 'waiting for the judge'}
            <button className="link" onClick={() => set({ panel: { kind: 'brief', attempt: attempts.length - 1 } })}>Read the claims</button></li>}
          {txs.some(t => t.kind === 'swap' && t.ok) && <li><b>Upgrade bought</b> {link(['swap'])}</li>}
          {txs.some(t => t.kind === 'bonus') && <li><b>Bonus paid</b> {link(['bonus'])}</li>}
          {txs.some(t => t.kind === 'refund') && <li><b>Budget returned</b> {link(['refund'])}</li>}
        </ol>
        {problems.map((p, i) => <p className="error" key={i}>{p}</p>)}
      </>}
      {outcome
        ? <button className="primary" onClick={() => { set({ view: null, lit: null, panel: null }); setMinimised(false) }}>Post another job</button>
        : <button className="secondary" onClick={skipAhead}>Skip ahead</button>}
    </section>
  )
}
