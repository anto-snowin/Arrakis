// Creates scout/scribe/raven/judge subnames under ENS_PARENT on Sepolia and writes their records.
// The guild key must own ENS_PARENT.
import { createPublicClient, createWalletClient, getAddress, http, labelhash, namehash, parseAbi, zeroAddress, type Hex } from 'viem'
import { sepolia } from 'viem/chains'
import { normalize } from 'viem/ens'
import { AGENTS, ROLES } from '../shared/town'
import { ENS_PARENT, SEPOLIA_RPC, sepoliaAccounts } from '../server/config'

const REGISTRY = '0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e'
const WRAPPER = '0x0635513f179D50A207757E05759CbD106d7dFcE8'
const registryAbi = parseAbi([
  'function owner(bytes32) view returns (address)',
  'function resolver(bytes32) view returns (address)',
  'function setSubnodeRecord(bytes32 node, bytes32 label, address owner, address resolver, uint64 ttl)',
])
const wrapperAbi = parseAbi([
  'function ownerOf(uint256) view returns (address)',
  'function setSubnodeRecord(bytes32 node, string label, address owner, address resolver, uint64 ttl, uint32 fuses, uint64 expiry) returns (bytes32)',
])
const resolverAbi = parseAbi([
  'function setAddr(bytes32 node, address a)', 'function setText(bytes32 node, string key, string value)',
])

const accounts = sepoliaAccounts()
if (!accounts) throw new Error('Keys missing. Run `npm run keys` first.')
if (!ENS_PARENT) throw new Error('Set ENS_PARENT in .env to a .eth name the guild key owns on Sepolia')

const { guild } = accounts
const transport = http(SEPOLIA_RPC)
const client = createPublicClient({ chain: sepolia, transport })
const wallet = createWalletClient({ chain: sepolia, transport, account: guild })
const done = async (hash: Hex, what: string) => {
  const { status } = await client.waitForTransactionReceipt({ hash })
  if (status !== 'success') throw new Error(`${what} reverted: ${hash}`)
  console.log(`${what}  ${hash}`)
}

const parent = namehash(normalize(ENS_PARENT))
const [owner, resolver] = await Promise.all([
  client.readContract({ address: REGISTRY, abi: registryAbi, functionName: 'owner', args: [parent] }),
  client.readContract({ address: REGISTRY, abi: registryAbi, functionName: 'resolver', args: [parent] }),
])
if (resolver === zeroAddress) throw new Error(`${ENS_PARENT} has no resolver on Sepolia. Register it at sepolia.app.ens.domains first.`)
const wrapped = getAddress(owner) === getAddress(WRAPPER)
const holder = wrapped
  ? await client.readContract({ address: WRAPPER, abi: wrapperAbi, functionName: 'ownerOf', args: [BigInt(parent)] })
  : owner
if (getAddress(holder) !== guild.address) throw new Error(`${ENS_PARENT} belongs to ${holder}, not to the guild key ${guild.address}`)

for (const id of AGENTS) {
  const node = namehash(`${id}.${normalize(ENS_PARENT)}`)
  await done(wrapped
    ? await wallet.writeContract({
        address: WRAPPER, abi: wrapperAbi, functionName: 'setSubnodeRecord',
        args: [parent, id, guild.address, resolver, 0n, 0, 0n],
      })
    : await wallet.writeContract({
        address: REGISTRY, abi: registryAbi, functionName: 'setSubnodeRecord',
        args: [parent, labelhash(id), guild.address, resolver, 0n],
      }), `${id}: name`)
  await done(await wallet.writeContract({
    address: resolver, abi: resolverAbi, functionName: 'setAddr', args: [node, accounts[id].address],
  }), `${id}: address`)
  for (const [key, value] of [['description', ROLES[id].about], ['arrakis.trade', ROLES[id].trade]]) {
    await done(await wallet.writeContract({ address: resolver, abi: resolverAbi, functionName: 'setText', args: [node, key, value] }), `${id}: ${key}`)
  }
}
