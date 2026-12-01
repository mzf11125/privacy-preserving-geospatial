// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @notice Minimal native-ETH escrow. Anyone may fund an escrow id. Only the bound `settler`
/// (the policy wallet) may release funds, and only up to the escrowed balance.
contract Escrow {
    address public immutable settler;
    mapping(bytes32 => uint256) public balanceOf;

    event Funded(bytes32 indexed escrowId, address indexed from, uint256 amount);
    event Released(bytes32 indexed escrowId, address indexed payee, uint256 amount);

    error NotSettler(address caller);
    error InsufficientEscrow(bytes32 escrowId, uint256 have, uint256 want);
    error TransferFailed();

    constructor(address settler_) {
        settler = settler_;
    }

    function fund(bytes32 escrowId) external payable {
        balanceOf[escrowId] += msg.value;
        emit Funded(escrowId, msg.sender, msg.value);
    }

    function release(bytes32 escrowId, address payee, uint256 amount) external {
        if (msg.sender != settler) revert NotSettler(msg.sender);
        uint256 have = balanceOf[escrowId];
        if (amount > have) revert InsufficientEscrow(escrowId, have, amount);
        balanceOf[escrowId] = have - amount;
        (bool ok,) = payee.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit Released(escrowId, payee, amount);
    }
}
