// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {KetryxJobs} from "../src/KetryxJobs.sol";
import {ISelfAgentRegistry} from "../src/ISelfAgentRegistry.sol";
import {MockCNGN, MockSelfRegistry} from "./mocks/Mocks.sol";

abstract contract Base is Test {
    KetryxJobs internal jobs;
    MockSelfRegistry internal registry;
    MockCNGN internal cngn;

    address internal admin = makeAddr("admin");
    address internal operator = makeAddr("operator");
    address internal settler = makeAddr("settler");
    address internal requester = makeAddr("requester");
    address internal stranger = makeAddr("stranger");

    bytes32 internal constant JOB = keccak256("job-1");
    bytes32 internal constant SPEC = keccak256("spec");
    bytes32 internal constant PAYMENT_TX = keccak256("x402-tx");
    bytes32 internal constant SEED = keccak256("server-seed");
    bytes32 internal constant POOL = keccak256("pool");
    uint128 internal constant FEE = 5_000_000; // 5.00 USD₮

    /// Witness agents: agentId i+1 is controlled by key witnessPk[i], human nullifier 1000+i,
    /// payout wallet (Self NFT owner) witnessWallet[i].
    uint256[6] internal witnessPk;
    address[6] internal witnessWallet;

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        registry = new MockSelfRegistry();
        cngn = new MockCNGN();
        jobs = new KetryxJobs(admin, operator, IERC20(address(cngn)), ISelfAgentRegistry(address(registry)), settler);

        for (uint256 i; i < 6; ++i) {
            witnessPk[i] = uint256(keccak256(abi.encode("witness", i)));
            witnessWallet[i] = makeAddr(string.concat("wallet", vm.toString(i)));
            registry.setAgent(i + 1, vm.addr(witnessPk[i]), 1000 + i, witnessWallet[i], true);
        }

        cngn.mint(settler, 1_000_000e6);
        vm.prank(settler);
        cngn.approve(address(jobs), type(uint256).max);
    }

    // ---------------------------------------------------------------- helpers

    function _open(bytes32 jobId, bytes32 paymentTx, uint8 maxW) internal {
        vm.prank(operator);
        jobs.openJob(
            jobId,
            SPEC,
            requester,
            FEE,
            paymentTx,
            maxW,
            uint64(block.timestamp + 1 hours),
            uint64(block.timestamp + 2 hours),
            keccak256(abi.encodePacked(SEED))
        );
    }

    function _open() internal {
        _open(JOB, PAYMENT_TX, 3);
    }

    function _ids(uint256 a, uint256 b) internal pure returns (uint256[] memory ids) {
        ids = new uint256[](2);
        ids[0] = a;
        ids[1] = b;
    }

    function _assign(uint256[] memory ids) internal {
        vm.prank(operator);
        jobs.assign(JOB, ids, SEED, POOL);
    }

    function _manifest(uint256 agentId) internal pure returns (bytes32) {
        return keccak256(abi.encode("manifest", agentId));
    }

    function _salt(uint256 agentId) internal pure returns (bytes32) {
        return keccak256(abi.encode("salt", agentId));
    }

    function _commitment(uint256 agentId) internal pure returns (bytes32) {
        return keccak256(abi.encode(_manifest(agentId), _salt(agentId), agentId));
    }

    function _sign(uint256 pk, bytes32 jobId, uint256 agentId, bytes32 commitment, uint64 deadline)
        internal
        view
        returns (bytes memory)
    {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, jobs.commitDigest(jobId, agentId, commitment, deadline));
        return abi.encodePacked(r, s, v);
    }

    /// Commits for agentId with its own key, relayed by `stranger` (anyone may relay).
    function _commit(uint256 agentId) internal {
        uint64 deadline = uint64(block.timestamp + 10 minutes);
        bytes32 c = _commitment(agentId);
        bytes memory sig = _sign(witnessPk[agentId - 1], JOB, agentId, c, deadline);
        vm.prank(stranger);
        jobs.commitEvidence(JOB, agentId, c, deadline, sig);
    }

    function _reveal(uint256 agentId) internal {
        vm.prank(operator);
        jobs.revealEvidence(JOB, agentId, _manifest(agentId), _salt(agentId));
    }

    function _finalize(KetryxJobs.Verdict v) internal {
        vm.prank(operator);
        jobs.finalize(JOB, v, keccak256("report"));
    }

    function _amounts(uint256 a, uint256 b) internal pure returns (uint256[] memory xs) {
        xs = new uint256[](2);
        xs[0] = a;
        xs[1] = b;
    }

    /// open → assign(1,2) → both commit → both reveal
    function _toRevealed() internal {
        _open();
        _assign(_ids(1, 2));
        _commit(1);
        _commit(2);
        _reveal(1);
        _reveal(2);
    }

    function _status(bytes32 jobId) internal view returns (KetryxJobs.Status) {
        return jobs.getJob(jobId).status;
    }
}
