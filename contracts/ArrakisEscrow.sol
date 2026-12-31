// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title ArrakisEscrow
/// @notice Holds a job's budget until the judge rules on the work.
///
/// The judge names the worker and the bid when it settles, so posters trust the
/// judge key to be honest about both. What the contract enforces is that money
/// moves only on a passing score, never exceeds the budget, and always goes back
/// to the poster if nobody rules before the deadline.
contract ArrakisEscrow {
    enum Status { None, Open, Settled, Refunded }

    struct Job {
        address poster;
        uint96 budget;
        uint64 deadline;
        Status status;
        uint32 rejections;
        bytes32 topicHash;
    }

    uint256 public constant PASS_SCORE = 70;
    uint256 public constant FEE_BPS = 500; // judge and guild each earn 5% of the bid
    uint64 public constant DURATION = 1 days;

    address public immutable judge;
    address public immutable guild;

    mapping(bytes32 jobId => Job) public jobs;
    /// @notice Money owed to addresses that could not receive a direct payment.
    mapping(address account => uint256) public credits;

    event JobPosted(bytes32 indexed jobId, address indexed poster, uint256 budget, bytes32 topicHash);
    event WorkRejected(bytes32 indexed jobId, address indexed worker, uint256 score, bytes32 briefHash);
    event JobSettled(
        bytes32 indexed jobId, address indexed worker, uint256 score, bytes32 briefHash,
        uint256 workerPaid, uint256 judgeFee, uint256 guildFee, uint256 returned
    );
    event JobRefunded(bytes32 indexed jobId, address indexed poster, uint256 amount);
    event Credited(address indexed account, uint256 amount);

    error OnlyJudge();
    error BadAddress();
    error BadBudget();
    error JobExists();
    error JobNotOpen();
    error ScoreTooLow();
    error ScoreOutOfRange();
    error BidTooHigh();
    error NotRefundable();
    error NothingToWithdraw();
    error TransferFailed();

    modifier onlyJudge() {
        if (msg.sender != judge) revert OnlyJudge();
        _;
    }

    constructor(address judge_, address guild_) {
        if (judge_ == address(0) || guild_ == address(0)) revert BadAddress();
        judge = judge_;
        guild = guild_;
    }

    /// @notice Lock a budget. No agent starts before this has happened.
    function postJob(bytes32 jobId, bytes32 topicHash) external payable {
        if (msg.value == 0 || msg.value > type(uint96).max) revert BadBudget();
        if (jobs[jobId].status != Status.None) revert JobExists();
        jobs[jobId] = Job({
            poster: msg.sender,
            budget: uint96(msg.value),
            deadline: uint64(block.timestamp) + DURATION,
            status: Status.Open,
            rejections: 0,
            topicHash: topicHash
        });
        emit JobPosted(jobId, msg.sender, msg.value, topicHash);
    }

    /// @notice Record a failing score. Releases nothing.
    function reject(bytes32 jobId, address worker, uint256 score, bytes32 briefHash) external onlyJudge {
        Job storage job = jobs[jobId];
        if (job.status != Status.Open) revert JobNotOpen();
        if (score >= PASS_SCORE) revert ScoreOutOfRange();
        job.rejections++;
        emit WorkRejected(jobId, worker, score, briefHash);
    }

    /// @notice Pay worker, judge and guild in one transaction; return the rest to the poster.
    function settle(bytes32 jobId, address worker, uint256 bid, uint256 score, bytes32 briefHash)
        external
        onlyJudge
    {
        Job storage job = jobs[jobId];
        if (job.status != Status.Open) revert JobNotOpen();
        if (score < PASS_SCORE) revert ScoreTooLow();
        if (score > 100) revert ScoreOutOfRange();
        if (worker == address(0)) revert BadAddress();

        uint256 budget = job.budget;
        if (bid == 0 || bid > budget) revert BidTooHigh();
        uint256 fee = (bid * FEE_BPS) / 10_000;
        if (bid + 2 * fee > budget) revert BidTooHigh();
        uint256 rest = budget - bid - 2 * fee;

        job.status = Status.Settled;
        emit JobSettled(jobId, worker, score, briefHash, bid, fee, fee, rest);

        _pay(worker, bid);
        _pay(judge, fee);
        _pay(guild, fee);
        _pay(job.poster, rest);
    }

    /// @notice Return the whole budget: by the judge at any time (every bidder
    /// failed), or by the poster once the deadline has passed.
    function refund(bytes32 jobId) external {
        Job storage job = jobs[jobId];
        if (job.status != Status.Open) revert JobNotOpen();
        bool expired = msg.sender == job.poster && block.timestamp > job.deadline;
        if (msg.sender != judge && !expired) revert NotRefundable();
        job.status = Status.Refunded;
        emit JobRefunded(jobId, job.poster, job.budget);
        _pay(job.poster, job.budget);
    }

    function withdrawCredits() external {
        uint256 amount = credits[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        credits[msg.sender] = 0;
        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    /// @dev One recipient that refuses ETH, or burns gas, must not block the others.
    function _pay(address to, uint256 amount) private {
        if (amount == 0) return;
        (bool ok,) = to.call{value: amount, gas: 50_000}("");
        if (!ok) {
            credits[to] += amount;
            emit Credited(to, amount);
        }
    }
}
