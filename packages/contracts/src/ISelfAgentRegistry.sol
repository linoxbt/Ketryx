// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice The SelfAgentRegistry views Ketryx uses (Celo mainnet 0xaC3DF9ABf80d0F5c020C06B04Cced27763355944).
/// @dev Signatures match @selfxyz/agent-sdk 0.3.1 REGISTRY_ABI and were read live on 28 Nov 2026.
///      An EVM agent's key is bytes32(uint256(uint160(agentAddress))).
interface ISelfAgentRegistry {
    function getAgentId(bytes32 agentPubKey) external view returns (uint256);
    function isProofFresh(uint256 agentId) external view returns (bool);
    function getHumanNullifier(uint256 agentId) external view returns (uint256);
    /// @dev The agent NFT owner. In `linked` mode this is the human's own wallet (humanAddress).
    function ownerOf(uint256 agentId) external view returns (address);
}
