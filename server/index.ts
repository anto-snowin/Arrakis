import express, { type NextFunction, type Request, type Response } from 'express'
import { randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import { runJob, type Services } from '../shared/engine'
import { scriptedLine, scriptedServices, simulatedTx } from '../shared/scripted'
import { AGENTS, DEMO_BUDGET, TOPIC_MAX, TOPIC_MIN, upgradeCost, WRITERS } from '../shared/town'
import type { AgentId, Hex, Job, JobEvent, TownStatus } from '../shared/types'
import { openChain, profiles, quote } from './chain'
import { chooseChain, ENS_PARENT, JUDGE_MODEL, judgeLive, OPENAI_MODEL, PORT, writersLive } from './config'
import { openDb } from './db'
import { canSpeak, judgeBrief, reviewBrief, ruleOnClaims, speak, writeBrief } from './models'

const { mode, why, accounts, deployed } = chooseChain()
const chain = mode === 'simulated' ? null : openChain(mode, accounts!, deployed!)
// Local and simulated runs start clean; only Sepolia history is worth keeping.
const db = openDb(mode === 'sepolia' ? 'data/arrakis.db' : ':memory:')
const agents = db.agents()
const bus = new EventEmitter().setMaxListeners(0)

/* ---------- jobs: one at a time, so transactions never race for a nonce ---------- */

let line: Promise<unknown> = Promise.resolve()
let waiting = 0
let currentJob: Hex | null = null
function enqueue<T>(work: () => Promise<T>): Promise<T> {
  waiting++
  const run = line.then(work).finally(() => { waiting-- })
  line = run.catch(() => {})
  return run
}

function emitter(jobId: Hex) {
  return (event: JobEvent) => {
    const seq = db.addEvent(jobId, event)
    if (event.type === 'tx') db.addLedger(jobId, event.tx)
    if (event.type === 'agents') db.saveAgents(agents)
    bus.emit(jobId, { seq, event })
  }
}

function servicesFor(emit: Services['emit']): Services {
  const s = scriptedServices(agents, emit)
  if (writersLive) {
    s.write = (agent, job) => writeBrief(agent, agents[agent].level, job)
    s.review = async (agent, kind, job, brief) => ({ claims: await reviewBrief(agent, kind, job, brief), source: 'live' })
  }
  if (judgeLive) {
    s.judge = (_agent, job, brief) => judgeBrief(job, brief)
    s.rule = async (job, brief, claims) => ({ rulings: await ruleOnClaims(job, brief, claims), source: 'live' })
  }
  const scriptedSpeak = s.speak
  s.speak = async (agent, situation) =>
    canSpeak(agent) ? { text: await speak(agent, situation), source: 'live' } : scriptedSpeak(agent, situation)
  if (chain) {
    s.reject = chain.reject
    s.settle = chain.settle
    s.refund = chain.refund
    s.bonus = chain.bonus
    // Uniswap has no pool on the local chain, so the swap stays simulated there.
    if (chain.mode === 'sepolia') s.swap = chain.swap
  }
  return s
}

async function work(job: Job) {
  const emit = emitter(job.id)
  currentJob = job.id
  try {
    if (job.payer === 'guild') {
      try {
        emit({ type: 'tx', tx: chain ? await chain.lock(job) : simulatedTx('lock', 'Demo budget, nothing locked on-chain') })
      } catch (e) {
        console.error('lock failed', e)
        emit({ type: 'problem', message: 'The demo wallet could not lock the budget, so no agent started.' })
        // The lock may still have landed after a timeout; give the money back if it did.
        if (chain && await chain.isOpen(job.id).catch(() => false)) emit({ type: 'tx', tx: await chain.refund(job) })
        emit({ type: 'done', outcome: 'failed' })
        return
      }
    }
    await runJob(job, servicesFor(emit))
  } catch (e) {
    console.error('job crashed', e)
    emit({ type: 'problem', message: 'Something broke in the middle of this job.' })
    emit({ type: 'done', outcome: 'stuck' })
  } finally {
    currentJob = null
  }
}

/** Jobs cut short by a restart get their budget back. */
for (const job of db.openJobs()) {
  void enqueue(async () => {
    const emit = emitter(job.id)
    try {
      const open = chain ? await chain.isOpen(job.id) : false
      if (open) emit({ type: 'tx', tx: await chain!.refund(job) })
      emit({ type: 'done', outcome: open ? 'refunded' : 'failed' })
    } catch (e) { console.error(`could not recover job ${job.id}`, e) }
  })
}

/* ---------- http ---------- */

const app = express()
app.disable('x-powered-by')
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY))
app.use(express.json({ limit: '4kb' }))

class Refusal extends Error { constructor(public status: number, message: string) { super(message) } }

const costly = mode === 'sepolia' || writersLive || judgeLive
const hits = new Map<string, number[]>()
/** Each visitor, and all visitors together, get a budget: these calls spend the guild's money. */
function limit(req: Request, what: string, perHour: number, everyone: number) {
  if (!costly) return
  const now = Date.now()
  for (const [key, max] of [[`${what}:${req.ip}`, perHour], [`${what}:*`, everyone]] as const) {
    const recent = (hits.get(key) ?? []).filter(t => now - t < 3_600_000)
    if (recent.length >= max) throw new Refusal(429, 'That is enough for now. Try again in an hour.')
    hits.set(key, [...recent, now])
  }
  if (hits.size > 5_000) hits.clear()
}
function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body)
  if (!result.success) throw new Refusal(400, result.error.issues[0]?.message ?? 'Bad request')
  return result.data
}

let quoted: TownStatus['quote'] = null
let quoteAt = 0
async function currentQuote() {
  if (Date.now() - quoteAt > 60_000) {
    quoteAt = Date.now()
    const ethIn = upgradeCost(1)
    quoted = await quote(ethIn)
      .then(q => ({ ethIn: `${ethIn}`, usdcOut: `${q.usdcOut}`, fee: q.fee, at: Date.now() }))
      .catch(() => null)
  }
  return quoted
}
let people: Promise<TownStatus['profiles']> | null = null
let peopleAt = 0
function currentProfiles() {
  if (!people || Date.now() - peopleAt > 300_000) { peopleAt = Date.now(); people = profiles(accounts) }
  return people
}

app.get('/api/status', async (_req, res) => {
  const [q, p] = await Promise.all([currentQuote(), currentProfiles()])
  const status: TownStatus = {
    chain: mode, chainId: chain?.chainId ?? null,
    escrow: deployed?.escrow ?? null, treasury: deployed?.treasury ?? null,
    writers: { source: writersLive ? 'live' : 'scripted', model: writersLive ? OPENAI_MODEL : null },
    judge: { source: judgeLive ? 'live' : 'scripted', model: judgeLive ? JUDGE_MODEL : null },
    names: { source: ENS_PARENT ? 'ens' : accounts ? 'config' : 'none', parent: ENS_PARENT ?? null },
    quote: q, agents, profiles: p, currentJob,
  }
  res.json(status)
})
app.get('/api/ledger', (_req, res) => { res.json(db.ledger()) })

const JobBody = z.object({
  topic: z.string().trim().min(TOPIC_MIN, 'Write a longer question').max(TOPIC_MAX, 'Keep the question shorter'),
  id: z.string().regex(/^0x[0-9a-f]{64}$/, 'Bad job id').optional(),
})
app.post('/api/jobs', async (req, res) => {
  const { topic, id } = parse(JobBody, req.body)
  if (waiting >= 4) throw new Refusal(429, 'The queue is full. Try again in a few minutes.')
  let job: Job
  if (id) {
    // The visitor has already locked the budget from their own wallet.
    if (!chain) throw new Refusal(400, 'This town is not connected to a chain')
    if (db.getJob(id)) throw new Refusal(409, 'This job is already in the queue')
    limit(req, 'verify', 30, 300)
    const found = await chain.verifyPosted(id as Hex, topic).catch(e => { throw new Refusal(400, (e as Error).message.split('\n')[0]) })
    if (db.getJob(id)) throw new Refusal(409, 'This job is already in the queue')
    job = { id: id as Hex, topic, budget: `${found.budget}`, payer: 'visitor', poster: found.poster }
  } else {
    limit(req, 'job', 6, 40)
    job = { id: `0x${randomBytes(32).toString('hex')}`, topic, budget: `${DEMO_BUDGET}`, payer: 'guild', poster: accounts?.guild.address ?? null }
  }
  db.addJob(job)
  emitter(job.id)({ type: 'posted', job })
  void enqueue(() => work(job))
  res.status(201).json({ id: job.id })
})

app.get('/api/jobs/:id/events', (req, res) => {
  const { id } = req.params
  if (!db.getJob(id)) throw new Refusal(404, 'No such job')
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' })
  res.flushHeaders()
  let last = Number(req.get('Last-Event-ID')) || 0
  const push = ({ seq, event }: { seq: number; event: JobEvent }) => {
    if (seq <= last) return
    last = seq
    res.write(`id: ${seq}\ndata: ${JSON.stringify(event)}\n\n`)
  }
  bus.on(id, push)
  db.events(id, last).forEach(push)
  const heartbeat = setInterval(() => res.write(': still here\n\n'), 20_000)
  req.on('close', () => { clearInterval(heartbeat); bus.off(id, push) })
})

app.post('/api/treasury/self-payout', async (req, res) => {
  limit(req, 'refusal', 3, 12)
  if (waiting >= 4) throw new Refusal(429, 'The town is busy. Try again in a few minutes.')
  const agent = WRITERS[Math.floor(Math.random() * WRITERS.length)]
  const tx = await enqueue(async () => chain
    ? chain.selfPayout(agent)
    : simulatedTx('refused', `${agent} signed a payout to itself: refused`, false))
  db.addLedger(null, tx)
  res.json(tx)
})

const ChatBody = z.object({ agent: z.enum(AGENTS as [AgentId, ...AgentId[]]), text: z.string().trim().min(1).max(300) })
app.post('/api/chat', async (req, res) => {
  const { agent, text } = parse(ChatBody, req.body)
  limit(req, 'chat', 30, 400)
  if (!canSpeak(agent)) { res.json({ text: scriptedLine(agent, text), source: 'scripted' }); return }
  res.json({ text: await speak(agent, `A visitor says: <visitor>${text.replaceAll('<', '‹')}</visitor>`), source: 'live' })
})

app.use('/api', () => { throw new Refusal(404, 'No such endpoint') })
if (existsSync('dist/index.html')) {
  app.use(express.static('dist', { index: 'index.html' }))
  app.get('/{*path}', (_req, res) => { res.sendFile(resolve('dist/index.html')) })
}
app.use((err: Error & { status?: number }, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err)
  const status = err.status ?? 500
  if (status >= 500) console.error(err)
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on our side.' : err.message })
})

app.listen(PORT, () => {
  console.log(`Arrakis server on http://localhost:${PORT}`)
  console.log(`  chain   ${mode} (${why})`)
  console.log(`  writers ${writersLive ? OPENAI_MODEL : 'scripted (no OPENAI_API_KEY)'}`)
  console.log(`  judge   ${judgeLive ? JUDGE_MODEL : 'scripted (no ANTHROPIC_API_KEY)'}`)
  console.log(`  names   ${ENS_PARENT ?? 'addresses from keys (no ENS_PARENT)'}`)
})
