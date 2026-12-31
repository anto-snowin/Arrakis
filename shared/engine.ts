import { auction, MAX_LEVEL, PASS_SCORE, split, upgradeCost, WRITERS } from './town'
import type {
  AgentId, AgentState, Brief, Claim, Job, JobEvent, Ruling, Source, Tx, Verdict, WriterId,
} from './types'

/** Everything the job needs from the outside. The server passes live services, the browser scripted ones. */
export interface Services {
  agents: Record<AgentId, AgentState>
  emit(event: JobEvent): void
  write(agent: WriterId, job: Job): Promise<Brief>
  judge(agent: WriterId, job: Job, brief: Brief): Promise<Verdict>
  review(agent: WriterId, kind: Claim['kind'], job: Job, brief: Brief): Promise<{ claims: Omit<Claim, 'id'>[]; source: Source }>
  rule(job: Job, brief: Brief, claims: Claim[]): Promise<{ rulings: Ruling[]; source: Source }>
  speak(agent: AgentId, situation: string): Promise<{ text: string; source: Source }>
  reject(job: Job, agent: WriterId, score: number, brief: Brief): Promise<Tx>
  settle(job: Job, agent: WriterId, bid: bigint, score: number, brief: Brief): Promise<{ tx: Tx; address: string | null }>
  refund(job: Job): Promise<Tx>
  bonus(job: Job, agent: WriterId): Promise<Tx | null>
  swap(agent: WriterId, ethIn: bigint): Promise<{ tx: Tx; usdcOut: string | null }>
}

const reasonOf = (e: unknown) => (e instanceof Error ? e.message.split('\n')[0] : String(e))

/** Runs one job from auction to payout. The budget is already locked when this starts. */
export async function runJob(job: Job, s: Services): Promise<void> {
  const say = async (agent: AgentId, situation: string) => {
    // Chatter is decoration: losing a line must never affect a job.
    try { s.emit({ type: 'say', agent, ...(await s.speak(agent, situation)) }) } catch { /* stay quiet */ }
  }
  const shareAgents = () => s.emit({ type: 'agents', agents: structuredClone(s.agents) })

  let winner: WriterId | null = null
  let brief: Brief | null = null
  try {
    const bids = auction(job.id, BigInt(job.budget), s.agents)
    s.emit({ type: 'bids', bids })

    for (const [i, bid] of bids.entries()) {
      s.emit({ type: 'awarded', agent: bid.agent, price: bid.price, attempt: i + 1 })
      const [draft] = await Promise.all([
        s.write(bid.agent, job),
        say(bid.agent, i === 0 ? 'You won the auction and are about to start writing.' : 'The previous writer failed and the job is now yours.'),
      ])
      s.emit({ type: 'brief', agent: bid.agent, brief: draft })

      const verdict = await s.judge(bid.agent, job, draft)
      const passed = verdict.score >= PASS_SCORE
      s.emit({ type: 'verdict', agent: bid.agent, verdict, passed })

      if (!passed) {
        s.emit({ type: 'tx', tx: await s.reject(job, bid.agent, verdict.score, draft) })
        s.agents[bid.agent].reputation = Math.max(0, s.agents[bid.agent].reputation - 8)
        shareAgents()
        await say(bid.agent, `The judge scored your brief ${verdict.score} out of 100. You are not paid.`)
        continue
      }

      const price = BigInt(bid.price)
      const { tx, address } = await s.settle(job, bid.agent, price, verdict.score, draft)
      winner = bid.agent
      brief = draft
      s.emit({ type: 'tx', tx })
      const parts = split(BigInt(job.budget), price)
      s.emit({
        type: 'paid', agent: winner, address,
        worker: `${parts.worker}`, judge: `${parts.judge}`, guild: `${parts.guild}`, returned: `${parts.returned}`,
      })
      const earn = (id: AgentId, wei: bigint) => {
        const a = s.agents[id]
        a.earned = `${BigInt(a.earned) + wei}`
        a.purse = `${BigInt(a.purse) + wei}`
      }
      earn(winner, parts.worker)
      earn('judge', parts.judge)
      s.agents[winner].wins++
      s.agents[winner].reputation += 10
      shareAgents()
      break
    }
  } catch (e) {
    s.emit({ type: 'problem', message: reasonOf(e) })
  }

  if (!winner || !brief) {
    try {
      s.emit({ type: 'tx', tx: await s.refund(job) })
      s.emit({ type: 'done', outcome: 'refunded' })
    } catch (e) {
      s.emit({ type: 'problem', message: `Refund failed: ${reasonOf(e)}. The poster can reclaim the budget after the deadline.` })
      s.emit({ type: 'done', outcome: 'stuck' })
    }
    return
  }

  // The worker has been paid. Nothing below may undo or hide that, so each step fails on its own.
  const step = async (name: string, run: () => Promise<void>) => {
    try { await run() } catch (e) { s.emit({ type: 'problem', message: `${name}: ${reasonOf(e)}` }) }
  }
  const [author, text] = [winner, brief]
  await step('Review', () => reviewBrief(job, author, text, s).then(shareAgents))
  // The swap's USDC goes to the treasury, which is what the bonus is paid from.
  await step('Upgrade', async () => {
    const a = s.agents[author]
    const cost = upgradeCost(a.level)
    if (a.level >= MAX_LEVEL || BigInt(a.purse) < cost) return
    const { tx, usdcOut } = await s.swap(author, cost)
    s.emit({ type: 'tx', tx })
    if (!tx.ok) return
    a.purse = `${BigInt(a.purse) - cost}`
    a.level++
    s.emit({ type: 'upgrade', agent: author, level: a.level, ethIn: `${cost}`, usdcOut })
    shareAgents()
  })
  await step('Bonus', async () => {
    const tx = await s.bonus(job, author)
    if (tx) s.emit({ type: 'tx', tx })
  })
  await say(author, 'Your brief passed and you have been paid.')
  s.emit({ type: 'done', outcome: 'paid' })
}

async function reviewBrief(job: Job, author: WriterId, brief: Brief, s: Services) {
  const [attacker, helper] = WRITERS.filter(w => w !== author)
  const found = await Promise.all([
    s.review(attacker, 'attack', job, brief),
    s.review(helper, 'fix', job, brief),
  ])
  const claims: Claim[] = found.flatMap(f => f.claims).map((c, i) => ({ ...c, id: `c${i + 1}` }))
  if (!claims.length) return
  s.emit({ type: 'claims', claims, source: found.every(f => f.source === 'live') ? 'live' : 'scripted' })

  const { rulings, source } = await s.rule(job, brief, claims)
  const points = scoreRulings(author, claims, rulings)
  for (const [id, n] of Object.entries(points) as [AgentId, number][]) {
    s.agents[id].reputation = Math.max(0, s.agents[id].reputation + n)
  }
  s.emit({ type: 'rulings', rulings, points, source })
}

/** Points move only when the judge has ruled on a claim. Unruled claims count for nothing. */
export function scoreRulings(author: WriterId, claims: Claim[], rulings: Ruling[]) {
  const points: Partial<Record<AgentId, number>> = {}
  const add = (id: AgentId, n: number) => { points[id] = (points[id] ?? 0) + n }
  for (const claim of claims) {
    const ruling = rulings.find(r => r.claimId === claim.id)
    if (!ruling) continue
    if (claim.kind === 'fix') { if (ruling.upheld) add(claim.by, 5) }
    else if (ruling.upheld) { add(claim.by, claim.stake); add(author, -Math.ceil(claim.stake / 2)) }
    else add(claim.by, -claim.stake)
  }
  return points
}
