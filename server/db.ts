import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { AGENTS, newAgents } from '../shared/town'
import type { AgentId, AgentState, Job, JobEvent, LedgerRow, Tx } from '../shared/types'

export function openDb(file: string) {
  if (file !== ':memory:') mkdirSync('data', { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS jobs   (id TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, job_id TEXT NOT NULL, body TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS events_job ON events (job_id, seq);
    CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, job_id TEXT, body TEXT NOT NULL);
  `)
  const q = {
    addJob: db.prepare('INSERT INTO jobs (id, body, at) VALUES (?, ?, ?)'),
    getJob: db.prepare('SELECT body FROM jobs WHERE id = ?'),
    openJobs: db.prepare('SELECT body FROM jobs WHERE done = 0 ORDER BY at'),
    closeJob: db.prepare('UPDATE jobs SET done = 1 WHERE id = ?'),
    addEvent: db.prepare('INSERT INTO events (job_id, body) VALUES (?, ?)'),
    events: db.prepare('SELECT seq, body FROM events WHERE job_id = ? AND seq > ? ORDER BY seq'),
    agents: db.prepare('SELECT id, body FROM agents'),
    saveAgent: db.prepare('INSERT INTO agents (id, body) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET body = excluded.body'),
    addLedger: db.prepare('INSERT INTO ledger (at, job_id, body) VALUES (?, ?, ?)'),
    ledger: db.prepare('SELECT id, at, job_id, body FROM ledger ORDER BY id DESC LIMIT 100'),
  }
  const body = <T>(row: unknown) => JSON.parse((row as { body: string }).body) as T
  return {
    addJob: (job: Job) => { q.addJob.run(job.id, JSON.stringify(job), Date.now()) },
    getJob: (id: string) => { const row = q.getJob.get(id); return row ? body<Job>(row) : null },
    openJobs: () => q.openJobs.all().map(r => body<Job>(r)),
    addEvent(jobId: string, event: JobEvent) {
      const { lastInsertRowid } = q.addEvent.run(jobId, JSON.stringify(event))
      if (event.type === 'done') q.closeJob.run(jobId)
      return Number(lastInsertRowid)
    },
    events: (jobId: string, after = 0) =>
      q.events.all(jobId, after).map(r => ({ seq: Number(r.seq), event: body<JobEvent>(r) })),
    agents(): Record<AgentId, AgentState> {
      const agents = newAgents()
      for (const row of q.agents.all()) agents[row.id as AgentId] = body<AgentState>(row)
      return agents
    },
    saveAgents(agents: Record<AgentId, AgentState>) {
      for (const id of AGENTS) q.saveAgent.run(id, JSON.stringify(agents[id]))
    },
    addLedger: (jobId: string | null, tx: Tx) => { q.addLedger.run(Date.now(), jobId, JSON.stringify(tx)) },
    ledger: (): LedgerRow[] => q.ledger.all().map(r =>
      ({ id: Number(r.id), at: Number(r.at), jobId: r.job_id as string | null, tx: body<Tx>(r) })),
    close: () => db.close(),
  }
}
export type Db = ReturnType<typeof openDb>
