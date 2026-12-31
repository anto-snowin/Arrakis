// Usage: tsx scripts/deploy.ts local | sepolia
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  createPublicClient, createWalletClient, formatEther, getContractAddress, http, parseEther, type Abi, type Hex,
} from 'viem'
import { hardhat, sepolia } from 'viem/chains'
import { UNISWAP } from '../shared/abi'
import { LOCAL_RPC, localAccounts, SEPOLIA_RPC, sepoliaAccounts } from '../server/config'

const target = process.argv[2]
if (target !== 'local' && target !== 'sepolia') throw new Error('Say which chain: local or sepolia')
const local = target === 'local'

const accounts = local ? localAccounts() : sepoliaAccounts()
if (!accounts) throw new Error('Keys missing. Run `npm run keys` first.')
const { guild, judge } = accounts
const chain = local ? hardhat : sepolia
const transport = http(local ? LOCAL_RPC : SEPOLIA_RPC)
const client = createPublicClient({ chain, transport, pollingInterval: local ? 100 : 3000 })
const wallet = createWalletClient({ chain, transport, account: guild })

if (local) {
  for (let i = 0; ; i++) {
    try { await client.getChainId(); break } catch (e) {
      if (i === 60) throw e
      await new Promise(r => setTimeout(r, 500))
    }
  }
} else {
  const balance = await client.getBalance({ address: guild.address })
  if (balance < parseEther('0.02')) {
    throw new Error(`The guild wallet ${guild.address} has ${formatEther(balance)} Sepolia ETH and needs at least 0.02. Fund it from a faucet.`)
  }
}

const artifact = (path: string) =>
  JSON.parse(readFileSync(`artifacts/contracts/${path}.json`, 'utf8')) as { abi: Abi; bytecode: Hex }
async function deploy(path: string, args: unknown[]) {
  const hash = await wallet.deployContract({ ...artifact(path), args })
  const receipt = await client.waitForTransactionReceipt({ hash })
  if (receipt.status !== 'success' || !receipt.contractAddress) throw new Error(`${path} failed to deploy`)
  console.log(`${path.split('/').at(-1)} at ${receipt.contractAddress}`)
  return receipt.contractAddress as Hex
}

let usdc: Hex = UNISWAP.usdc
if (local) {
  const nonce = await client.getTransactionCount({ address: guild.address })
  const treasury = getContractAddress({ from: guild.address, nonce: BigInt(nonce) + 1n })
  usdc = await deploy('local/LocalUSDC.sol/LocalUSDC', [treasury, 1_000_000_000n])
}
const treasury = await deploy('ArrakisTreasury.sol/ArrakisTreasury', [guild.address, judge.address, usdc])
const escrow = await deploy('ArrakisEscrow.sol/ArrakisEscrow', [judge.address, guild.address])

mkdirSync('deployments', { recursive: true })
writeFileSync(`deployments/${target}.json`, JSON.stringify({ chainId: chain.id, escrow, treasury, usdc }, null, 2) + '\n')
console.log(`Saved deployments/${target}.json`)

if (!local) {
  // The judge pays gas for every ruling; the writers need a little to have a payout refused on-chain.
  for (const [name, floor] of [['judge', '0.005'], ['scout', '0.001'], ['scribe', '0.001'], ['raven', '0.001']] as const) {
    const to = accounts[name].address
    if (await client.getBalance({ address: to }) >= parseEther(floor)) continue
    const hash = await wallet.sendTransaction({ to, value: parseEther(floor) })
    await client.waitForTransactionReceipt({ hash })
    console.log(`Sent ${floor} ETH to ${name} for gas`)
  }
}
