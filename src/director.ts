import { runJob } from '../shared/engine'
import { scriptedLine, scriptedServices, simulatedTx } from '../shared/scripted'
import { DEMO_BUDGET, WRITERS } from '../shared/town'
import type { AgentId, Hex, Job, JobEvent, TownStatus, Tx } from '../shared/types'
import { distance, HOME, PLACES, RIM, route, type PlaceId, type Spot } from './places'
import { offlineStatus, positions, useTown, type JobView } from './store'
import { eth, title } from './text'

export const WALK_SPEED = 5.2
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const town = useTown.getState

/* ---------- playing events back at walking pace ---------- */

const queue: JobEvent[] = []
let playing = false
let hurry = false
let wake: (() => void) | null = null

export function skipAhead() { hurry = true; wake?.() }
export const isHurrying = () => hurry || calm.matches

const pause = (ms: number) => hurry ? Promise.resolve() : new Promise<void>(done => {
  const timer = setTimeout(finish, calm.matches ? Math.min(ms, 500) : ms)
  function finish() { clearTimeout(timer); wake = null; done() }
  wake = finish
})

async function play(event: JobEvent) {
  queue.push(event)
  if (playing) return
  playing = true
  while (queue.length) {
    try { await show(queue.shift()!) } catch (e) { console.error(e) }
  }
  playing = false
  hurry = false
}

/** Send agents somewhere and wait until the slowest should have arrived. */
function send(moves: Partial<Record<AgentId, Spot>>, carry = false) {
  const times = (Object.entries(moves) as [AgentId, Spot][]).map(([id, goal]) => {
    town().walk(id, { goal, carry })
    return distance(positions[id], route(positions[id], goal)) / WALK_SPEED
  })
  return pause(Math.max(0, ...times) * 1000 + 250)
}

let bubbleKey = 0
function say(id: AgentId, text: string, note?: string, ms = 5200) {
  const key = ++bubbleKey
  town().set({ bubbles: { ...town().bubbles, [id]: { text, note, key } } })
  setTimeout(() => {
    const { bubbles } = town()
    if (bubbles[id]?.key === key) town().set({ bubbles: { ...bubbles, [id]: undefined } })
  }, ms)
}
const now = (text: string, lit: PlaceId | null = null) => { town().patchView({ now: text }); town().set({ lit }) }

const TX_PLACE: Record<Tx['kind'], PlaceId> = {
  lock: 'vault', reject: 'vault', settle: 'vault', refund: 'vault', bonus: 'treasury', refused: 'treasury', swap: 'swap',
}
const near = (place: PlaceId, side = 0): Spot => [PLACES[place].door[0] + side, PLACES[place].door[1] + Math.abs(side) * 0.3]

async function show(event: JobEvent) {
  const { view, patchView, set } = town()
  switch (event.type) {
    case 'posted':
      set({ view: newView(event.job), bubbles: {} })
      now('Posted. Locking the budget before anyone starts.', 'board')
      return pause(900)
    case 'tx':
      patchView({ txs: [...(view?.txs ?? []), event.tx] })
      if (event.tx.kind === 'lock') now('The budget is locked in the vault.', 'vault')
      if (event.tx.kind === 'refund') now('The budget went back to the poster.', 'vault')
      if (event.tx.kind === 'reject') now('Nothing was released. The next bidder is up.', 'vault')
      if (event.tx.kind === 'bonus') {
        now('A bonus from the treasury: the guild master signed it, the judge submitted it.', 'treasury')
        if (view?.paid) await send({ [view.paid.agent]: near('treasury') })
      }
      return pause(event.tx.kind === 'settle' ? 300 : 1300)
    case 'bids': {
      now('Three writers are bidding. The cheapest gets the job.', 'pit')
      patchView({ bids: event.bids, round: 0 })
      await send(RIM)
      for (let round = 0; round < event.bids[0].rounds.length; round++) {
        patchView({ round })
        for (const bid of event.bids) say(bid.agent, eth(bid.rounds[round]), undefined, 1500)
        await pause(1300)
      }
      return
    }
    case 'awarded': {
      patchView({ attempts: [...(view?.attempts ?? []), { agent: event.agent, price: event.price }] })
      now(event.attempt === 1
        ? `${title(event.agent)} won with the cheapest bid and is writing.`
        : `${title(event.agent)} was next in line and is writing a new brief.`, 'scriptorium')
      const others = Object.fromEntries(WRITERS.filter(w => w !== event.agent).map(w => [w, HOME[w]]))
      return send({ ...others, [event.agent]: near('scriptorium') })
    }
    case 'brief':
      patchAttempt({ brief: event.brief })
      now(`${title(event.agent)} is taking the brief to the judge.`, 'gate')
      return send({ [event.agent]: near('gate', -1.6) }, true)
    case 'verdict':
      patchAttempt({ verdict: event.verdict })
      now(event.passed ? `Scored ${event.verdict.score}. That passes.` : `Scored ${event.verdict.score}. It needed 70.`, 'gate')
      say('judge', `${event.verdict.score} out of 100`, undefined, 3500)
      town().walk(event.agent, { carry: false })
      return pause(2200)
    case 'paid':
      patchView({ paid: event })
      now(`${title(event.agent)} is paid ${eth(event.worker)} from the vault.`, 'vault')
      await send({ [event.agent]: near('vault') })
      return pause(900)
    case 'claims': {
      patchView({ claims: event.claims, reviewSource: event.source })
      now('The other writers are arguing about the brief.', 'steps')
      const critics = [...new Set(event.claims.map(c => c.by))]
      await send(Object.fromEntries(critics.map((c, i) => [c, near('steps', i * 1.7 - 0.8)])))
      for (const c of event.claims.slice(0, 3)) {
        say(c.by, c.kind === 'attack' ? `I stake ${c.stake} points on a flaw.` : 'I have a fix.', undefined, 2200)
        await pause(900)
      }
      return
    }
    case 'rulings':
      patchView({ rulings: event.rulings, points: event.points })
      now(`The judge upheld ${event.rulings.filter(r => r.upheld).length} of ${event.rulings.length} claims.`, 'steps')
      return pause(1800)
    case 'upgrade':
      now(`${title(event.agent)} traded earnings for an upgrade and is now level ${event.level}.`, 'swap')
      await send({ [event.agent]: near('swap') })
      return pause(900)
    case 'say':
      say(event.agent, event.text, event.source === 'scripted' ? 'scripted' : undefined)
      return
    case 'agents':
      set({ status: { ...town().status, agents: event.agents } })
      return
    case 'problem':
      patchView({ problems: [...(view?.problems ?? []), event.message] })
      return
    case 'done':
      patchView({ outcome: event.outcome })
      now({
        paid: 'Done. The writer has been paid.', refunded: 'Done. Nobody passed, so the budget went back.',
        failed: 'This job never started.', stuck: 'This job stopped before it was settled.',
      }[event.outcome])
      void refresh()
      await send(HOME)
  }
}

const newView = (job: Job): JobView => ({
  job, now: '', bids: [], round: 0, attempts: [], paid: null, claims: [], rulings: [], points: {},
  reviewSource: null, txs: [], problems: [], outcome: null,
})
function patchAttempt(patch: Partial<JobView['attempts'][number]>) {
  const attempts = town().view?.attempts ?? []
  town().patchView({ attempts: attempts.map((a, i) => (i === attempts.length - 1 ? { ...a, ...patch } : a)) })
}

/* ---------- talking to the server, or standing in for it ---------- */

export class Rejected extends Error {}
/** null means there is no server to talk to. */
async function call<T>(path: string, body?: unknown): Promise<T | null> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, body === undefined ? undefined
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  } catch { return null }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json().catch(() => null) : null
  if (res.ok && data) return data as T
  if (data?.error) throw new Rejected(data.error)
  return null
}

export async function refresh() {
  const [status, ledger] = await Promise.all([
    call<TownStatus>('/status').catch(() => null),
    call<ReturnType<typeof town>['ledger']>('/ledger').catch(() => null),
  ])
  if (!status) {
    if (town().online !== false) town().set({ online: false, status: { ...offlineStatus(), agents: town().status.agents } })
    return
  }
  // While a job plays, the figures on screen must not run ahead of the story.
  const agents = playing ? town().status.agents : status.agents
  town().set({ online: true, status: { ...status, agents }, ledger: ledger ?? town().ledger })
}

let source: EventSource | null = null
function follow(id: Hex) {
  source?.close()
  source = new EventSource(`/api/jobs/${id}/events`)
  const mine = source
  source.onmessage = m => {
    const event = JSON.parse(m.data) as JobEvent
    if (event.type === 'done') mine.close()
    void play(event)
  }
}

export async function start() {
  await refresh()
  const { currentJob } = town().status
  if (currentJob) follow(currentJob)
  setInterval(() => { if (!document.hidden) void refresh() }, 30_000)
}

/** `id` is set when the visitor has already locked the budget from their own wallet. */
export async function postJob(topic: string, id?: Hex) {
  const made = await call<{ id: Hex }>('/jobs', { topic, id })
  if (made) return follow(made.id)
  if (id) throw new Rejected('Your budget is locked, but the server did not answer. Try again; the job is still open.')
  town().set({ online: false, status: { ...offlineStatus(), agents: town().status.agents } })
  void runOffline(topic)
}

async function runOffline(topic: string) {
  const id = `0x${[...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('')}` as Hex
  const job: Job = { id, topic, budget: `${DEMO_BUDGET}`, payer: 'guild', poster: null }
  const emit = (event: JobEvent) => {
    if (event.type === 'tx') addToLedger(event.tx, id)
    void play(event)
  }
  emit({ type: 'posted', job })
  emit({ type: 'tx', tx: simulatedTx('lock', 'Demo budget, nothing locked on-chain') })
  await runJob(job, scriptedServices(structuredClone(town().status.agents), emit))
}
const addToLedger = (tx: Tx, jobId: string | null) => {
  const { ledger, set } = town()
  set({ ledger: [{ id: (ledger[0]?.id ?? 0) + 1, at: Date.now(), jobId, tx }, ...ledger] })
}

export async function trySelfPayout() {
  const tx = await call<Tx>('/treasury/self-payout', {})
  if (tx) await refresh()
  else addToLedger(simulatedTx('refused', 'raven signed a payout to itself: refused', false), null)
  town().set({ lit: TX_PLACE.refused })
}

export async function chat(agent: AgentId, text: string) {
  const reply = await call<{ text: string; source: 'live' | 'scripted' }>('/chat', { agent, text })
    ?? { text: scriptedLine(agent, text), source: 'scripted' as const }
  say(agent, reply.text, reply.source === 'scripted' ? 'scripted' : undefined, 7000)
  return reply
}
