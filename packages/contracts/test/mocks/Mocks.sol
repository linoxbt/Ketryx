// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ISelfAgentRegistry} from "../../src/ISelfAgentRegistry.sol";

/// @dev Stand-in for SelfAgentRegistry with the same view semantics.
contract MockSelfRegistry is ISelfAgentRegistry {
    struct Agent {
        bool fresh;
        uint256 nullifier;
        address owner;
    }

    mapping(bytes32 => uint256) public idOf;
    mapping(uint256 => Agent) public agents;

    function setAgent(uint256 agentId, address agentAddress, uint256 nullifier, address owner, bool fresh) external {
        idOf[bytes32(uint256(uint160(agentAddress)))] = agentId;
        agents[agentId] = Agent(fresh, nullifier, owner);
    }

    function setFresh(uint256 agentId, bool fresh) external {
        agents[agentId].fresh = fresh;
    }

    function getAgentId(bytes32 agentPubKey) external view returns (uint256) {
        return idOf[agentPubKey];
    }

    function isProofFresh(uint256 agentId) external view returns (bool) {
        return agents[agentId].fresh;
    }

    function getHumanNullifier(uint256 agentId) external view returns (uint256) {
        return agents[agentId].nullifier;
    }

    function ownerOf(uint256 agentId) external view returns (address) {
        return agents[agentId].owner;
    }
}

contract MockCNGN is ERC20 {
    constructor() ERC20("cNGN", "cNGN") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
