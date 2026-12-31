// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice Stand-in for USDC on the local development chain. Never deployed to Sepolia.
contract LocalUSDC {
    string public constant name = "Local USD Coin";
    string public constant symbol = "USDC";
    uint8 public constant decimals = 6;
    mapping(address => uint256) public balanceOf;

    event Transfer(address indexed from, address indexed to, uint256 value);

    constructor(address to, uint256 supply) {
        balanceOf[to] = supply;
        emit Transfer(address(0), to, supply);
    }

    function transfer(address to, uint256 value) external returns (bool) {
        balanceOf[msg.sender] -= value;
        balanceOf[to] += value;
        emit Transfer(msg.sender, to, value);
        return true;
    }
}

/// @notice Test helper: an account that refuses ETH until told otherwise.
contract StubbornPoster {
    bool public open;

    function post(address escrow, bytes32 jobId) external payable {
        (bool ok,) = escrow.call{value: msg.value}(
            abi.encodeWithSignature("postJob(bytes32,bytes32)", jobId, bytes32(0))
        );
        require(ok);
    }

    function openAndWithdraw(address escrow) external {
        open = true;
        (bool ok,) = escrow.call(abi.encodeWithSignature("withdrawCredits()"));
        require(ok);
    }

    receive() external payable {
        require(open, "no thanks");
    }
}
