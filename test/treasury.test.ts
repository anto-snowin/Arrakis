import { getContractAddress, type Address } from 'viem'
import { beforeEach, describe, expect, it } from 'vitest'
import { deploy, deployer, guild, id, judge, pub, read, send, worker, type C } from './evm'

describe('ArrakisTreasury', () => {
  let usdc: C, treasury: C
  const job = id('job'), deadline = 10n ** 11n
  beforeEach(async () => {
    const nonce = await pub.getTransactionCount({ address: deployer.address })
    const future = getContractAddress({ from: deployer.address, nonce: BigInt(nonce) + 1n })
    usdc = await deploy('local/LocalUSDC', 'LocalUSDC', [future, 1_000_000n])
    treasury = await deploy('ArrakisTreasury', 'ArrakisTreasury', [guild.address, judge.address, usdc.address])
    expect(treasury.address.toLowerCase()).toBe(future.toLowerCase())
  })
  const sign = (by: any, to: Address, amount = 500n, until = deadline) => by.signTypedData({
    domain: { name: 'ArrakisTreasury', version: '1', chainId: 31337, verifyingContract: treasury.address },
    types: { Bonus: [
      { name: 'jobId', type: 'bytes32' }, { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' }, { name: 'deadline', type: 'uint256' },
    ] },
    primaryType: 'Bonus', message: { jobId: job, to, amount, deadline: until },
  })

  it('pays when the master signs and the judge submits, once', async () => {
    const sig = await sign(guild, worker.address)
    await send(treasury, judge, 'payBonus', [job, worker.address, 500n, deadline, sig])
    expect(await read(usdc, 'balanceOf', [worker.address])).toBe(500n)
    await expect(send(treasury, judge, 'payBonus', [job, worker.address, 500n, deadline, sig])).rejects.toThrow('AlreadyPaid')
  })

  it('refuses a payout an agent signs to itself', async () => {
    const sig = await sign(worker, worker.address)
    await expect(send(treasury, worker, 'payBonus', [job, worker.address, 500n, deadline, sig])).rejects.toThrow('SelfPayout')
    await expect(send(treasury, judge, 'payBonus', [job, worker.address, 500n, deadline, sig])).rejects.toThrow('SelfPayout')
  })

  it('needs both keys: neither master nor judge can pay alone', async () => {
    const byMaster = await sign(guild, worker.address), byJudge = await sign(judge, worker.address)
    await expect(send(treasury, guild, 'payBonus', [job, worker.address, 500n, deadline, byMaster])).rejects.toThrow('SubmitterNotJudge')
    await expect(send(treasury, judge, 'payBonus', [job, worker.address, 500n, deadline, byJudge])).rejects.toThrow('SignerNotMaster')
  })

  it('refuses altered amounts and expired signatures', async () => {
    const sig = await sign(guild, worker.address)
    await expect(send(treasury, judge, 'payBonus', [job, worker.address, 501n, deadline, sig])).rejects.toThrow('SignerNotMaster')
    const old = await sign(guild, worker.address, 500n, 1n)
    await expect(send(treasury, judge, 'payBonus', [job, worker.address, 500n, 1n, old])).rejects.toThrow('Expired')
  })

  it('cannot be deployed with one key in both roles', async () => {
    await expect(deploy('ArrakisTreasury', 'ArrakisTreasury', [judge.address, judge.address, usdc.address])).rejects.toThrow()
  })
})
