// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

/// @title ArrakisTreasury
/// @notice Guild treasury that needs two different keys for every bonus: the
/// guild master signs it off-chain, the judge submits it. Neither can pay alone.
contract ArrakisTreasury {
    bytes32 private constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 public constant BONUS_TYPEHASH =
        keccak256("Bonus(bytes32 jobId,address to,uint256 amount,uint256 deadline)");
    uint256 private constant HALF_ORDER = 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    address public immutable master;
    address public immutable judge;
    IERC20 public immutable token;

    /// @notice One bonus per job, which also makes signatures single-use.
    mapping(bytes32 jobId => bool) public bonusPaid;

    event BonusPaid(bytes32 indexed jobId, address indexed to, uint256 amount);

    error KeysMustDiffer();
    error BadAddress();
    error SubmitterNotJudge(address submitter);
    error SignerNotMaster(address signer);
    error SelfPayout();
    error AlreadyPaid();
    error Expired();
    error BadSignature();
    error TransferFailed();

    constructor(address master_, address judge_, IERC20 token_) {
        if (master_ == address(0) || judge_ == address(0) || address(token_) == address(0)) revert BadAddress();
        if (master_ == judge_) revert KeysMustDiffer();
        master = master_;
        judge = judge_;
        token = token_;
    }

    function payBonus(bytes32 jobId, address to, uint256 amount, uint256 deadline, bytes calldata signature)
        external
    {
        address signer = _recover(bonusDigest(jobId, to, amount, deadline), signature);
        if (to == signer || to == msg.sender) revert SelfPayout();
        if (msg.sender != judge) revert SubmitterNotJudge(msg.sender);
        if (signer != master) revert SignerNotMaster(signer);
        if (block.timestamp > deadline) revert Expired();
        if (bonusPaid[jobId]) revert AlreadyPaid();

        bonusPaid[jobId] = true;
        emit BonusPaid(jobId, to, amount);
        if (!token.transfer(to, amount)) revert TransferFailed();
    }

    function bonusDigest(bytes32 jobId, address to, uint256 amount, uint256 deadline)
        public
        view
        returns (bytes32)
    {
        bytes32 domain = keccak256(
            abi.encode(DOMAIN_TYPEHASH, keccak256("ArrakisTreasury"), keccak256("1"), block.chainid, address(this))
        );
        bytes32 message = keccak256(abi.encode(BONUS_TYPEHASH, jobId, to, amount, deadline));
        return keccak256(abi.encodePacked("\x19\x01", domain, message));
    }

    function _recover(bytes32 digest, bytes calldata sig) private pure returns (address signer) {
        if (sig.length != 65) revert BadSignature();
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        if (uint256(s) > HALF_ORDER) revert BadSignature();
        signer = ecrecover(digest, uint8(sig[64]), r, s);
        if (signer == address(0)) revert BadSignature();
    }
}
