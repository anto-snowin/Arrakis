import { keccak256, parseAbi, toHex } from 'viem'

export const escrowAbi = parseAbi([
  'function postJob(bytes32 jobId, bytes32 topicHash) payable',
  'function reject(bytes32 jobId, address worker, uint256 score, bytes32 briefHash)',
  'function settle(bytes32 jobId, address worker, uint256 bid, uint256 score, bytes32 briefHash)',
  'function refund(bytes32 jobId)',
  'function jobs(bytes32) view returns (address poster, uint96 budget, uint64 deadline, uint8 status, uint32 rejections, bytes32 topicHash)',
  'error OnlyJudge()', 'error BadAddress()', 'error BadBudget()', 'error JobExists()', 'error JobNotOpen()',
  'error ScoreTooLow()', 'error ScoreOutOfRange()', 'error BidTooHigh()', 'error NotRefundable()',
])
export const JOB_OPEN = 1

export const treasuryAbi = parseAbi([
  'function payBonus(bytes32 jobId, address to, uint256 amount, uint256 deadline, bytes signature)',
  'error SubmitterNotJudge(address submitter)', 'error SignerNotMaster(address signer)', 'error SelfPayout()',
  'error AlreadyPaid()', 'error Expired()', 'error BadSignature()', 'error TransferFailed()',
])
export const bonusTypes = {
  Bonus: [
    { name: 'jobId', type: 'bytes32' }, { name: 'to', type: 'address' },
    { name: 'amount', type: 'uint256' }, { name: 'deadline', type: 'uint256' },
  ],
} as const

export const erc20Abi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
])

/** Uniswap v3 on Sepolia. */
export const UNISWAP = {
  quoter: '0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3',
  router: '0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E',
  weth: '0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14',
  usdc: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
  fees: [500, 3000, 10000],
} as const
export const quoterAbi = parseAbi([
  'struct QuoteParams { address tokenIn; address tokenOut; uint256 amountIn; uint24 fee; uint160 sqrtPriceLimitX96; }',
  'function quoteExactInputSingle(QuoteParams params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
])
export const routerAbi = parseAbi([
  'struct SwapParams { address tokenIn; address tokenOut; uint24 fee; address recipient; uint256 amountIn; uint256 amountOutMinimum; uint160 sqrtPriceLimitX96; }',
  'function exactInputSingle(SwapParams params) payable returns (uint256 amountOut)',
])

export const hashText = (text: string) => keccak256(toHex(text))
