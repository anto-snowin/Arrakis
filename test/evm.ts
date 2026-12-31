import { network } from 'hardhat'
import { readFileSync } from 'node:fs'
import { beforeAll } from 'vitest'
import {
  createPublicClient, createTestClient, createWalletClient, custom, keccak256, parseEther, toHex,
  type Abi, type Address, type Hex,
} from 'viem'
import { mnemonicToAccount } from 'viem/accounts'
import { hardhat } from 'viem/chains'

const artifact = (file: string, name: string) =>
  JSON.parse(readFileSync(`artifacts/contracts/${file}.sol/${name}.json`, 'utf8')) as { abi: Abi; bytecode: Hex }

const account = (addressIndex: number) =>
  mnemonicToAccount('test test test test test test test test test test test junk', { addressIndex })
export const [deployer, guild, judge, worker, poster, stranger] = [0, 1, 2, 3, 4, 5].map(account)
export const id = (s: string) => keccak256(toHex(s))
export const ETH = parseEther

export let pub: any, chain: any
let wallet: any
beforeAll(async () => {
  const { provider } = await (network as any).create()
  const transport = custom(provider)
  pub = createPublicClient({ chain: hardhat, transport, cacheTime: 0, pollingInterval: 20 })
  wallet = createWalletClient({ chain: hardhat, transport })
  chain = createTestClient({ chain: hardhat, mode: 'hardhat', transport })
})

export async function deploy(file: string, name: string, args: unknown[]) {
  const { abi, bytecode } = artifact(file, name)
  const hash = await wallet.deployContract({ abi, bytecode, args, account: deployer })
  const { contractAddress } = await pub.waitForTransactionReceipt({ hash })
  return { abi, address: contractAddress as Address }
}
export type C = { abi: Abi; address: Address }
export const read = (c: C, functionName: string, args: unknown[] = []) => pub.readContract({ ...c, functionName, args })
export async function send(c: C, from: any, functionName: string, args: unknown[], value = 0n) {
  await pub.simulateContract({ ...c, functionName, args, value, account: from })
  const hash = await wallet.writeContract({ ...c, functionName, args, value, account: from })
  return pub.waitForTransactionReceipt({ hash })
}
export const balance = (address: Address) => pub.getBalance({ address })
