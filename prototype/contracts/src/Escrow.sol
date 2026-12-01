// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @notice Minimal native-ETH escrow. Anyone may fund an escrow id. Only the bound `settler`
/// (the policy wallet) may release funds, and only up to the escrowed balance.
/// Refund path (finding F3): the first funder of an escrow id is its payer. After `refundDelay`
/// the payer can take back whatever has not been released, so a dead oracle cannot freeze funds forever.
contract Escrow {
    address public immutable settler;
    uint64 public immutable refundDelay;
    mapping(bytes32 => uint256) public balanceOf;
    mapping(bytes32 => address) public payerOf;
    mapping(bytes32 => uint64) public refundAfter;

    event Funded(bytes32 indexed escrowId, address indexed from, uint256 amount);
    event Released(bytes32 indexed escrowId, address indexed payee, uint256 amount);
    event Refunded(bytes32 indexed escrowId, address indexed payer, uint256 amount);

    error NotSettler(address caller);
    error InsufficientEscrow(bytes32 escrowId, uint256 have, uint256 want);
    error TransferFailed();
    error NotPayer(address caller, address payer);
    error RefundNotYetAvailable(uint64 refundAfter, uint256 nowTs);
    error NothingToRefund(bytes32 escrowId);

    constructor(address settler_, uint64 refundDelay_) {
        settler = settler_;
        refundDelay = refundDelay_;
    }

    /// @notice The first funder becomes the payer and starts the refund clock. Only the payer can top up.
    function fund(bytes32 escrowId) external payable {
        address payer = payerOf[escrowId];
        if (payer == address(0)) {
            payerOf[escrowId] = msg.sender;
            refundAfter[escrowId] = uint64(block.timestamp) + refundDelay;
        } else if (payer != msg.sender) {
            revert NotPayer(msg.sender, payer);
        }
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

    /// @notice Payer takes back the unreleased balance once the refund deadline has passed.
    function refund(bytes32 escrowId) external {
        address payer = payerOf[escrowId];
        if (msg.sender != payer) revert NotPayer(msg.sender, payer);
        uint64 t = refundAfter[escrowId];
        if (block.timestamp < t) revert RefundNotYetAvailable(t, block.timestamp);
        uint256 have = balanceOf[escrowId];
        if (have == 0) revert NothingToRefund(escrowId);
        balanceOf[escrowId] = 0;
        (bool ok,) = payer.call{value: have}("");
        if (!ok) revert TransferFailed();
        emit Refunded(escrowId, payer, have);
    }
}
