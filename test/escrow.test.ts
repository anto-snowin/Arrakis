import { beforeEach, describe, expect, it } from 'vitest'
import { ETH, balance, chain, deploy, guild, id, judge, poster, read, send, stranger, worker, type C } from './evm'

describe('ArrakisEscrow', () => {
  let escrow: C
  const job = id('job')
  beforeEach(async () => { escrow = await deploy('ArrakisEscrow', 'ArrakisEscrow', [judge.address, guild.address]) })
  const post = () => send(escrow, poster, 'postJob', [job, id('topic')], ETH('1'))

  it('pays worker, judge and guild in one settlement and returns the rest', async () => {
    await post()
    const who = [worker, guild, poster].map(a => a.address)
    const before = await Promise.all(who.map(balance))
    await send(escrow, judge, 'settle', [job, worker.address, ETH('0.6'), 82n, id('brief')])
    const after = await Promise.all(who.map(balance))
    expect(after.map((b, i) => b - before[i])).toEqual([ETH('0.6'), ETH('0.03'), ETH('0.34')])
    expect(await balance(escrow.address)).toBe(0n)
    await expect(send(escrow, judge, 'settle', [job, worker.address, ETH('0.1'), 82n, id('b')])).rejects.toThrow('JobNotOpen')
  })

  it('releases nothing on a rejection and keeps the job open for the next bidder', async () => {
    await post()
    await send(escrow, judge, 'reject', [job, worker.address, 41n, id('brief')])
    expect(await balance(escrow.address)).toBe(ETH('1'))
    await expect(send(escrow, judge, 'settle', [job, worker.address, ETH('0.5'), 69n, id('b')])).rejects.toThrow('ScoreTooLow')
    await send(escrow, judge, 'settle', [job, worker.address, ETH('0.5'), 70n, id('b')])
  })

  it('only listens to the judge', async () => {
    await post()
    for (const who of [worker, guild, poster]) {
      await expect(send(escrow, who, 'settle', [job, worker.address, 1n, 90n, id('b')])).rejects.toThrow('OnlyJudge')
      await expect(send(escrow, who, 'reject', [job, worker.address, 1n, id('b')])).rejects.toThrow('OnlyJudge')
    }
  })

  it('refuses bids that do not leave room for the fees, duplicates and empty budgets', async () => {
    await post()
    await expect(send(escrow, judge, 'settle', [job, worker.address, ETH('0.95'), 90n, id('b')])).rejects.toThrow('BidTooHigh')
    await expect(send(escrow, judge, 'settle', [job, worker.address, 2n ** 255n, 90n, id('b')])).rejects.toThrow('BidTooHigh')
    await expect(post()).rejects.toThrow('JobExists')
    await expect(send(escrow, poster, 'postJob', [id('2'), id('t')], 0n)).rejects.toThrow('BadBudget')
  })

  it('refunds by the judge at once, by the poster only after the deadline', async () => {
    await post()
    await expect(send(escrow, poster, 'refund', [job])).rejects.toThrow('NotRefundable')
    await expect(send(escrow, stranger, 'refund', [job])).rejects.toThrow('NotRefundable')
    await chain.increaseTime({ seconds: 86_500 })
    await chain.mine({ blocks: 1 })
    await expect(send(escrow, stranger, 'refund', [job])).rejects.toThrow('NotRefundable')
    await send(escrow, poster, 'refund', [job])
    expect(await balance(escrow.address)).toBe(0n)

    await send(escrow, poster, 'postJob', [id('3'), id('t')], 5n)
    await send(escrow, judge, 'refund', [id('3')])
  })

  it('still pays the worker when the poster refuses ETH, and credits the poster', async () => {
    const stubborn = await deploy('local/LocalUSDC', 'StubbornPoster', [])
    await send(stubborn, poster, 'post', [escrow.address, job], ETH('1'))
    const before = await balance(worker.address)
    await send(escrow, judge, 'settle', [job, worker.address, ETH('0.5'), 90n, id('b')])
    expect((await balance(worker.address)) - before).toBe(ETH('0.5'))
    expect(await read(escrow, 'credits', [stubborn.address])).toBe(ETH('0.45'))
    await send(stubborn, poster, 'openAndWithdraw', [escrow.address])
    expect(await balance(stubborn.address)).toBe(ETH('0.45'))
  })
})
