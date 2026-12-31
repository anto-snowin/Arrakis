// Runs the real server against a real local chain and checks where the money went.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { createPublicClient, createWalletClient, http, parseAbi, parseEther, toHex } from 'viem'
import { mnemonicToAccount } from 'viem/accounts'
import { hardhat } from 'viem/chains'
import { escrowAbi, hashText } from '../shared/abi.ts'
import { scriptedVerdict } from '../shared/scripted.ts'
import { auction, PASS_SCORE } from '../shared/town.ts'

const PORT = '8799'
const base = `http://127.0.0.1:${PORT}`
// Model keys are blanked so a test run never costs anything.
const env = { ...process.env, PORT, OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', ANTHROPIC_AUTH_TOKEN: '', ANTHROPIC_PROFILE: '', ENS_PARENT: '' }
const children = []
const start = args => {
  const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  child.output = ''
  child.stdout.on('data', d => { child.output += d }); child.stderr.on('data', d => { child.output += d })
  children.push(child)
  return child
}
const until = async (what, check, ms = 30_000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const value = await check().catch(() => null)
    if (value) return value
    await new Promise(r => setTimeout(r, 200))
  }
  throw new Error(`Timed out: ${what}`)
}
const failures = []
const check = (what, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ` ${detail}`}`); if (!ok) failures.push(what) }
const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const events = async id => {
  const list = []
  const res = await fetch(`${base}/api/jobs/${id}/events`, { signal: AbortSignal.timeout(40_000) })
  let buffer = ''
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    const parts = buffer.split('\n\n'); buffer = parts.pop()
    for (const p of parts) { const data = p.split('\n').find(l => l.startsWith('data: ')); if (data) list.push(JSON.parse(data.slice(6))) }
    if (list.at(-1)?.type === 'done') break
  }
  return list
}

try {
  const client = createPublicClient({ transport: http('http://127.0.0.1:8545') })
  if (await client.getChainId().catch(() => null)) throw new Error('Port 8545 is already in use. Stop that chain first.')
  if (existsSync('deployments/local.json')) rmSync('deployments/local.json')
  start(['node_modules/hardhat/dist/src/cli.js', 'node'])
  const deploy = start(['--import', 'tsx', 'scripts/deploy.ts', 'local'])
  await until('deployment', async () => { if (deploy.exitCode > 0) throw deploy; return existsSync('deployments/local.json') })
  const server = start(['--import', 'tsx', 'server/index.ts', '--chain=local'])
  const status = await until('server', async () => (await fetch(`${base}/api/status`)).json())
  check('server reports the local chain', status.chain === 'local')
  check('models are reported as scripted', status.writers.source === 'scripted' && status.judge.source === 'scripted')

  const at = JSON.parse(readFileSync('deployments/local.json', 'utf8'))
  const balance = address => client.getBalance({ address })
  const usdc = address => client.readContract({ address: at.usdc, abi: parseAbi(['function balanceOf(address) view returns (uint256)']), functionName: 'balanceOf', args: [address] })

  let paid = 0, rejected = 0
  for (let i = 0; i < 4; i++) {
    const writers = ['scout', 'scribe', 'raven'].map(id => [id, status.profiles[id].address])
    const before = Object.fromEntries(await Promise.all(writers.map(async ([id, a]) => [id, [await balance(a), await usdc(a)]])))
    const res = await post('/api/jobs', { topic: `What limits desert solar farms? (${i})` })
    const { id } = await res.json()
    const list = await events(id)
    const outcome = list.at(-1).outcome
    const txs = list.filter(e => e.type === 'tx').map(e => e.tx)
    const receipts = await Promise.all(txs.filter(t => t.hash).map(t => client.getTransactionReceipt({ hash: t.hash })))
    const honest = receipts.every(r => r.status === 'success') && txs.every(t => (t.chain === 'local') === Boolean(t.hash))
    rejected += txs.filter(t => t.kind === 'reject').length
    let exact = true
    const won = list.find(e => e.type === 'paid')
    for (const [w, a] of writers) {
      const gained = (await balance(a)) - before[w][0], bonus = (await usdc(a)) - before[w][1]
      const expected = won?.agent === w ? BigInt(won.worker) : 0n
      if (gained !== expected || bonus !== (won?.agent === w ? 1_000_000n : 0n)) exact = false
    }
    if (won) paid++
    check(`job ${i + 1} (${outcome}): only the winner was paid, exactly its bid`, exact && outcome === (won ? 'paid' : 'refunded'), JSON.stringify(txs))
    check(`job ${i + 1}: every linked transaction is real`, honest)
  }
  // A visitor pays from their own wallet. The job id is picked so the cheapest bidder fails and the next one passes.
  const visitor = mnemonicToAccount('test test test test test test test test test test test junk', { addressIndex: 6 })
  const { agents } = await (await fetch(`${base}/api/status`)).json()
  const topic = 'Which wells recover fastest after a drought?', budget = parseEther('0.002')
  const passes = (id, bid) => scriptedVerdict(bid.agent, agents[bid.agent].level, { id }).score >= PASS_SCORE
  let id = null
  for (let i = 1; !id && i < 100_000; i++) {
    const candidate = toHex(i, { size: 32 }), bids = auction(candidate, budget, agents)
    if (!passes(candidate, bids[0]) && passes(candidate, bids[1])) id = candidate
  }
  if (!id) throw new Error('No job id makes the first bidder fail')
  const wallet = createWalletClient({ account: visitor, chain: hardhat, transport: http('http://127.0.0.1:8545') })
  await client.waitForTransactionReceipt({ hash: await wallet.writeContract({ address: at.escrow, abi: escrowAbi, functionName: 'postJob', args: [id, hashText(topic)], value: budget }) })
  check('a visitor job with the wrong topic is refused', (await post('/api/jobs', { topic: 'Some other question entirely', id })).status === 400)
  const beforeVisitor = await balance(visitor.address)
  check('a visitor job is accepted', (await post('/api/jobs', { topic, id })).status === 201)
  check('the same visitor job cannot run twice', (await post('/api/jobs', { topic, id })).status === 409)
  const own = await events(id)
  const steps = own.flatMap(e => (e.type === 'tx' ? [e.tx.kind] : e.type === 'awarded' ? [e.agent] : []))
  const order = auction(id, budget, agents).map(b => b.agent)
  check('a rejected brief passes the job to the next bidder', steps.slice(0, 4).join() === [order[0], 'reject', order[1], 'settle'].join(), steps.join())
  check('the unspent budget returns to the visitor', (await balance(visitor.address)) - beforeVisitor === BigInt(own.find(e => e.type === 'paid').returned))

  check('escrow is empty when every job is over', (await balance(at.escrow)) === 0n)
  check('at least one job was paid', paid > 0)
  console.log(`     ${paid} paid, ${rejected} briefs rejected`)

  const refused = await (await post('/api/treasury/self-payout')).json()
  const receipt = refused.hash && await client.getTransactionReceipt({ hash: refused.hash })
  check('a self-signed payout is mined and refused', refused.ok === false && receipt?.status === 'reverted', JSON.stringify(refused))
  check('short topics are refused', (await post('/api/jobs', { topic: 'hi' })).status === 400)
  check('a visitor job that was never locked is refused', (await post('/api/jobs', { topic: 'A perfectly fine question', id: `0x${'ab'.repeat(32)}` })).status === 400)
  check('malformed JSON is a 400', (await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' })).status === 400)
  check('unknown job is a 404', (await fetch(`${base}/api/jobs/0x1/events`)).status === 404)
  const chat = await (await post('/api/chat', { agent: 'raven', text: 'Hello' })).json()
  check('chat is labelled scripted without a model', chat.source === 'scripted' && chat.text.length > 0)
  const ledger = await (await fetch(`${base}/api/ledger`)).json()
  check('the ledger holds the refusal', ledger.some(r => r.tx.kind === 'refused'))
  if (failures.length) console.log('--- server output ---\n' + server.output.slice(-3000))
} catch (e) {
  failures.push(String(e))
  console.error(e.message, '\n', children.map(c => c.output.slice(-1500)).join('\n---\n'))
} finally {
  children.forEach(c => c.kill())
}
console.log(failures.length ? `\n${failures.length} failed` : '\nAll checks passed')
process.exit(failures.length ? 1 : 0)
