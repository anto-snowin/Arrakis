// Creates five fresh Sepolia wallets in .env. Never replaces a key that is already there.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { generatePrivateKey, privateKeyToAddress } from 'viem/accounts'

if (!existsSync('.env')) copyFileSync('.env.example', '.env')
let text = readFileSync('.env', 'utf8')
for (const name of ['GUILD_KEY', 'JUDGE_KEY', 'SCOUT_KEY', 'SCRIBE_KEY', 'RAVEN_KEY']) {
  const line = new RegExp(`^${name}=(.*)$`, 'm')
  let key = text.match(line)?.[1].trim()
  const kept = Boolean(key)
  if (!key) {
    key = generatePrivateKey()
    text = line.test(text) ? text.replace(line, `${name}=${key}`) : `${text.trimEnd()}\n${name}=${key}\n`
  }
  console.log(`${name.padEnd(11)} ${privateKeyToAddress(key as `0x${string}`)}${kept ? ' (kept)' : ''}`)
}
writeFileSync('.env', text)
console.log('\nSend about 0.05 Sepolia ETH to the GUILD_KEY address, then run: npm run deploy')
