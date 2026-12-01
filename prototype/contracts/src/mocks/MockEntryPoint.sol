// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {PackedUserOperation} from "../PolicyWallet.sol";

interface IAccount {
    function validateUserOp(PackedUserOperation calldata userOp, bytes32 userOpHash, uint256 missingAccountFunds)
        external
        returns (uint256);
}

/// @notice TEST/DEMO ONLY. Minimal stand-in for the ERC-4337 EntryPoint: validate, then execute callData.
/// It is not the canonical EntryPoint and does no gas accounting. Used so the validateUserOp path can be
/// exercised on Anvil and Sepolia without a bundler.
contract MockEntryPoint {
    error ValidationFailed(uint256 validationData);
    error ExecutionFailed(bytes returnData);

    event UserOperationHandled(address indexed sender, bytes32 userOpHash);

    function getUserOpHash(PackedUserOperation calldata op) public view returns (bytes32) {
        return keccak256(abi.encode(keccak256(abi.encode(op.sender, op.nonce, keccak256(op.callData))), address(this), block.chainid));
    }

    function handleOp(PackedUserOperation calldata op) external {
        bytes32 h = getUserOpHash(op);
        uint256 vd = IAccount(op.sender).validateUserOp(op, h, 0);
        if (vd != 0) revert ValidationFailed(vd);
        (bool ok, bytes memory ret) = op.sender.call(op.callData);
        if (!ok) {
            assembly { revert(add(ret, 32), mload(ret)) }
        }
        emit UserOperationHandled(op.sender, h);
    }
}
