import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AGENTS, PASS_SCORE, ROLES, UPGRADES, upgradeCost, MAX_LEVEL } from '../../shared/town'
import { CRITERIA, type AgentId, type LedgerRow } from '../../shared/types'
import { chat, trySelfPayout } from '../director'
import { PLACES, type PlaceId } from '../places'
import { explorer, useTown, type Panel } from '../store'
import { eth, Markdown, short, title, usdc } from '../text'
import { Proof } from './Proof'

export function SidePanel() {
  const panel = useTown(s => s.panel)
  const set = useTown(s => s.set)
  const box = useRef<HTMLElement>(null)
  const key = panel && JSON.stringify(panel)
  useEffect(() => {
    if (!key) return
    box.current?.focus({ preventScroll: true })
    box.current?.scrollTo(0, 0)
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') set({ panel: null }) }
    addEventListener('keydown', close)
    return () => removeEventListener('keydown', close)
  }, [key, set])
  if (!panel) return null
  return (
    <aside className="card side" ref={box} tabIndex={-1} aria-label="Details">
      <button className="quiet close" onClick={() => set({ panel: null })}>Close</button>
      <Content key={key} panel={panel} />
    </aside>
  )
}

function Content({ panel }: { panel: Panel }) {
  switch (panel.kind) {
    case 'place': return <PlaceCard id={panel.id} />
    case 'agent': return <AgentCard id={panel.id} />
    case 'brief': return <BriefCard attempt={panel.attempt} />
    case 'ranks': return <Ranks />
    case 'proof': return <Proof />
  }
}

export function TxLink({ row }: { row: LedgerRow }) {
  const { tx } = row
  return (
    <li data-ok={tx.ok}>
      <span>{title(tx.note)}</span>
      {tx.chain === 'sepolia' && tx.hash
        ? <a href={explorer('tx', tx.hash)} target="_blank" rel="noreferrer">{short(tx.hash)}</a>
        : <small>{tx.chain === 'local' ? `local chain ${tx.hash ? short(tx.hash) : ''}` : 'simulated'}</small>}
    </li>
  )
}
export function Ledger({ kinds, empty }: { kinds?: LedgerRow['tx']['kind'][]; empty: string }) {
  const rows = useTown(s => s.ledger).filter(r => !kinds || kinds.includes(r.tx.kind)).slice(0, kinds ? 6 : 40)
  return rows.length ? <ul className="ledger">{rows.map(r => <TxLink key={r.id} row={r} />)}</ul> : <p className="hint">{empty}</p>
}

const Address = ({ label, value }: { label: string; value: string | null }) => {
  const live = useTown(s => s.status.chain === 'sepolia')
  if (!value) return null
  return <p className="address"><span>{label}</span> {live
    ? <a href={explorer('address', value)} target="_blank" rel="noreferrer">{short(value)}</a> : <code>{short(value)}</code>}</p>
}

function PlaceCard({ id }: { id: PlaceId }) {
  const { status } = useTown()
  const extra: Partial<Record<PlaceId, ReactNode>> = {
    pit: <p className="hint">Bid prices come from a formula on each writer's level and reputation, not from a model. The Proof panel lists them as simulated.</p>,
    vault: <><Address label="Escrow contract" value={status.escrow} /><h3>Vault ledger</h3>
      <Ledger kinds={['lock', 'reject', 'settle', 'refund']} empty="Nothing has passed through the vault yet." /></>,
    swap: <>
      {status.quote
        ? <p className="figure"><b>{usdc(status.quote.usdcOut)}</b> for {eth(status.quote.ethIn)}, quoted live by Uniswap v3 on Sepolia</p>
        : <p className="hint">No live price right now: Uniswap could not be reached.</p>}
      <h3>Trades</h3><Ledger kinds={['swap']} empty="No upgrades bought yet." /></>,
    treasury: <Treasury />,
    registry: <ul className="names">{AGENTS.map(a => {
      const p = status.profiles[a]
      return <li key={a}><b>{p.name}</b> {p.address ? <Address label="" value={p.address} /> : <small>{status.names.source === 'ens' ? 'does not resolve' : 'no address yet'}</small>}</li>
    })}</ul>,
  }
  return <><h2>{PLACES[id].name}</h2><p>{PLACES[id].about}</p>{extra[id]}
    {id === 'registry' && status.names.source !== 'ens' && <p className="hint">ENS is not set up in this town, so {status.names.source === 'config' ? 'addresses come from the server\'s own keys' : 'the agents have no addresses'}.</p>}</>
}

function Treasury() {
  const treasury = useTown(s => s.status.treasury)
  const [state, setState] = useState<'idle' | 'busy' | string>('idle')
  const go = async () => {
    setState('busy')
    try { await trySelfPayout(); setState('idle') } catch (e) { setState((e as Error).message) }
  }
  return <>
    <Address label="Treasury contract" value={treasury} />
    <button className="secondary" onClick={go} disabled={state === 'busy'}>{state === 'busy' ? 'Trying' : 'Let an agent try to pay itself'}</button>
    {state !== 'idle' && state !== 'busy' && <p className="error" role="alert">{state}</p>}
    <h3>Treasury ledger</h3>
    <Ledger kinds={['bonus', 'refused']} empty="No bonuses and no refusals yet." />
  </>
}

function AgentCard({ id }: { id: AgentId }) {
  const { status } = useTown()
  const a = status.agents[id], profile = status.profiles[id]
  const [text, setText] = useState('')
  const [log, setLog] = useState<{ who: string; text: string; scripted?: boolean }[]>([])
  const [busy, setBusy] = useState(false)
  const talk = async (e: FormEvent) => {
    e.preventDefault()
    const said = text.trim()
    if (!said || busy) return
    setText(''); setBusy(true)
    setLog(l => [...l, { who: 'You', text: said }])
    try {
      const reply = await chat(id, said)
      setLog(l => [...l, { who: title(id), text: reply.text, scripted: reply.source === 'scripted' }])
    } catch (err) { setLog(l => [...l, { who: 'Town', text: (err as Error).message }]) }
    setBusy(false)
  }
  return <>
    <h2>{title(id)}</h2>
    <p><b>{ROLES[id].trade}.</b> {profile.records.description ?? ROLES[id].about}</p>
    <dl className="stats">
      {id !== 'judge' && <><div><dt>Level</dt><dd>{a.level}</dd></div><div><dt>Reputation</dt><dd>{a.reputation}</dd></div><div><dt>Jobs won</dt><dd>{a.wins}</dd></div></>}
      <div><dt>Earned</dt><dd>{eth(a.earned)}</dd></div>
    </dl>
    {id !== 'judge' && <p className="hint">{a.level >= MAX_LEVEL ? 'Fully upgraded.'
      : `Next upgrade: ${UPGRADES[a.level]}, for ${eth(upgradeCost(a.level))}. Has ${eth(a.purse)} to spend.`}</p>}
    <Address label={profile.name === id ? 'Wallet' : profile.name} value={profile.address} />
    <h3>Talk to {title(id)}</h3>
    {log.length > 0 && <ul className="chat" aria-live="polite">{log.map((l, i) =>
      <li key={i} data-you={l.who === 'You' || undefined}>{l.text}{l.scripted && <small> scripted</small>}</li>)}</ul>}
    <form className="talk" onSubmit={talk}>
      <label className="sr" htmlFor="say">Your message</label>
      <input id="say" value={text} maxLength={300} onChange={e => setText(e.target.value)} placeholder="Say something" autoComplete="off" />
      <button className="secondary" disabled={busy}>{busy ? 'Waiting' : 'Say it'}</button>
    </form>
  </>
}

function BriefCard({ attempt }: { attempt: number }) {
  const view = useTown(s => s.view)
  const a = view?.attempts[attempt]
  if (!a?.brief) return <p>This brief has not been written yet.</p>
  const { brief, verdict } = a
  const last = attempt === view!.attempts.length - 1
  return <>
    <h2>{brief.title}</h2>
    <p className="hint">Written by {title(a.agent)} for {eth(a.price)}{brief.source === 'scripted' && '. Scripted text, no model was called'}</p>
    {verdict && (
      <section className="verdict" data-pass={verdict.score >= PASS_SCORE}>
        <p className="score"><b>{verdict.score}</b> out of 100, {verdict.score >= PASS_SCORE ? 'passed' : 'failed'}</p>
        {CRITERIA.map(c => (
          <div className="bar" key={c}><span>{title(c)}</span><i><i style={{ width: `${verdict.criteria[c] * 4}%` }} /></i><span>{verdict.criteria[c]}</span></div>
        ))}
        <p>{verdict.reason}</p>
      </section>
    )}
    <Markdown text={brief.body} />
    {last && view!.claims.length > 0 && <>
      <h3>What the others said</h3>
      <ul className="claims">{view!.claims.map(c => {
        const r = view!.rulings.find(x => x.claimId === c.id)
        return <li key={c.id}>
          <p><b>{title(c.by)}</b> {c.kind === 'attack' ? `staked ${c.stake} points` : 'offered a fix'}</p>
          <p>{c.text}</p>
          <p className="ruling" data-upheld={r?.upheld}>{r ? `${r.upheld ? 'Upheld' : 'Dismissed'}. ${r.reason}` : 'Waiting for a ruling'}</p>
        </li>
      })}</ul>
      {Object.keys(view!.points).length > 0 && <p className="hint">Reputation: {Object.entries(view!.points).map(([k, n]) => `${title(k)} ${n > 0 ? '+' : ''}${n}`).join(', ')}</p>}
    </>}
  </>
}

function Ranks() {
  const { status, set } = useTown()
  const ranked = AGENTS.filter(a => a !== 'judge').sort((a, b) => status.agents[b].reputation - status.agents[a].reputation)
  return <>
    <h2>Agents</h2>
    <p>Ranked by reputation, which comes only from the judge's scores and rulings.</p>
    <ol className="ranks">{ranked.map(id => {
      const a = status.agents[id]
      return <li key={id}><button onClick={() => set({ panel: { kind: 'agent', id } })}>
        <b>{title(id)}</b><span className="rep">{a.reputation}</span>
        <small>Level {a.level}, {a.wins} {a.wins === 1 ? 'job' : 'jobs'} won, {eth(a.earned)} earned</small>
      </button></li>
    })}</ol>
    <button className="link" onClick={() => set({ panel: { kind: 'agent', id: 'judge' } })}>Meet the judge</button>
  </>
}
