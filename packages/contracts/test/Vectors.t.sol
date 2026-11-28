// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {KetryxJobs} from "../src/KetryxJobs.sol";
import {ISelfAgentRegistry} from "../src/ISelfAgentRegistry.sol";
import {MockCNGN, MockSelfRegistry} from "./mocks/Mocks.sol";

/// @notice Checks KetryxJobs against values and a witness signature produced by @ketryx/core
///         (test/fixtures/vectors.json). Proves the backend and the contract agree byte-for-byte
///         on the seed commit, evidence commitment, EIP-712 digest, signer check and pool hash.
contract VectorsTest is Test {
    string internal json;
    KetryxJobs internal jobs;
    MockSelfRegistry internal registry;
    address internal operator = makeAddr("operator");

    function setUp() public {
        json = vm.readFile(string.concat(vm.projectRoot(), "/test/fixtures/vectors.json"));
        vm.chainId(vm.parseJsonUint(json, ".chainId"));
        vm.warp(1_800_000_000);

        registry = new MockSelfRegistry();
        MockCNGN cngn = new MockCNGN();
        address at = vm.parseJsonAddress(json, ".verifyingContract");
        deployCodeTo(
            "KetryxJobs.sol:KetryxJobs",
            abi.encode(address(this), operator, IERC20(address(cngn)), ISelfAgentRegistry(address(registry)), operator),
            at
        );
        jobs = KetryxJobs(at);
    }

    function _b32(string memory key) internal view returns (bytes32) {
        return vm.parseJsonBytes32(json, key);
    }

    function test_SeedCommitMatches() public view {
        assertEq(keccak256(abi.encodePacked(_b32(".serverSeed"))), _b32(".seedCommit"));
    }

    function test_DrawSeedMatches() public view {
        bytes32 seed = keccak256(abi.encodePacked(_b32(".serverSeed"), _b32(".blockHash"), _b32(".jobId")));
        assertEq(seed, _b32(".seed"));
    }

    function test_CommitmentMatches() public view {
        uint256 agentId = vm.parseJsonUint(json, ".agentId");
        assertEq(keccak256(abi.encode(_b32(".manifestHash"), _b32(".salt"), agentId)), _b32(".commitment"));
    }

    function test_AgentKeyEncodingMatches() public view {
        address agent = vm.parseJsonAddress(json, ".agentAddress");
        assertEq(bytes32(uint256(uint160(agent))), _b32(".agentKey"));
    }

    function test_CommitDigestMatches() public view {
        bytes32 digest = jobs.commitDigest(
            _b32(".jobId"),
            vm.parseJsonUint(json, ".agentId"),
            _b32(".commitment"),
            uint64(vm.parseJsonUint(json, ".deadline"))
        );
        assertEq(digest, _b32(".commitDigest"));
    }

    function test_PoolHashMatches() public view {
        uint256[] memory pool = new uint256[](3);
        pool[0] = 3;
        pool[1] = 7;
        pool[2] = 11;
        assertEq(keccak256(abi.encode(pool)), _b32(".poolHash"));
    }

    /// The TypeScript-signed commitment is accepted onchain, and the TypeScript reveal opens it.
    function test_TypeScriptSignatureCommitsAndReveals() public {
        bytes32 jobId = _b32(".jobId");
        uint256 agentId = vm.parseJsonUint(json, ".agentId");
        registry.setAgent(agentId, vm.parseJsonAddress(json, ".agentAddress"), 77, makeAddr("w1"), true);
        registry.setAgent(8, makeAddr("agent8"), 88, makeAddr("w2"), true);

        vm.startPrank(operator);
        jobs.openJob(
            jobId,
            keccak256("spec"),
            makeAddr("requester"),
            5e6,
            keccak256("pay"),
            3,
            uint64(block.timestamp + 1 hours),
            uint64(block.timestamp + 2 hours),
            _b32(".seedCommit")
        );
        uint256[] memory ids = new uint256[](2);
        ids[0] = agentId;
        ids[1] = 8;
        jobs.assign(jobId, ids, _b32(".serverSeed"), _b32(".poolHash"));
        vm.stopPrank();

        jobs.commitEvidence(
            jobId,
            agentId,
            _b32(".commitment"),
            uint64(vm.parseJsonUint(json, ".deadline")),
            vm.parseJsonBytes(json, ".signature")
        );
        assertEq(jobs.getWitness(jobId, agentId).commitment, _b32(".commitment"));

        vm.warp(block.timestamp + 1 hours + 1);
        vm.prank(operator);
        jobs.revealEvidence(jobId, agentId, _b32(".manifestHash"), _b32(".salt"));
        assertEq(jobs.getWitness(jobId, agentId).manifestHash, _b32(".manifestHash"));
    }
}
