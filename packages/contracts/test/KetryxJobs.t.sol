// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {KetryxJobs} from "../src/KetryxJobs.sol";
import {Base} from "./Base.t.sol";

contract KetryxJobsTest is Base {
    // ------------------------------------------------------------ happy path

    function test_FullJob_PaysEachWitnessOwnWallet() public {
        _toRevealed();
        _finalize(KetryxJobs.Verdict.Confirmed);

        vm.expectEmit(true, true, false, true, address(jobs));
        emit KetryxJobs.WitnessPaid(JOB, 1, witnessWallet[0], 2_160e6);
        vm.prank(operator);
        jobs.payout(JOB, _ids(1, 2), _amounts(2_160e6, 2_160e6));

        assertEq(cngn.balanceOf(witnessWallet[0]), 2_160e6);
        assertEq(cngn.balanceOf(witnessWallet[1]), 2_160e6);
        KetryxJobs.Job memory j = jobs.getJob(JOB);
        assertEq(uint8(j.status), uint8(KetryxJobs.Status.Settled));
        assertEq(uint8(j.verdict), uint8(KetryxJobs.Verdict.Confirmed));
        assertEq(j.revealedCount, 2);
        assertEq(j.poolHash, POOL);
        assertTrue(jobs.getWitness(JOB, 1).paid);
    }

    // ---------------------------------------------------------------- openJob

    function test_OpenJob_RecordsFeeAndPayment() public {
        _open();
        KetryxJobs.Job memory j = jobs.getJob(JOB);
        assertEq(j.feeUsdt, FEE);
        assertEq(j.paymentTx, PAYMENT_TX);
        assertEq(j.requester, requester);
        assertTrue(jobs.paymentRecorded(PAYMENT_TX));
        assertEq(uint8(j.status), uint8(KetryxJobs.Status.Funded));
    }

    function test_OpenJob_RejectsReusedPayment() public {
        _open();
        vm.expectRevert(KetryxJobs.PaymentAlreadyRecorded.selector);
        _open(keccak256("job-2"), PAYMENT_TX, 3);
    }

    function test_OpenJob_RejectsDuplicateJob() public {
        _open();
        vm.expectRevert(KetryxJobs.JobExists.selector);
        _open(JOB, keccak256("other-payment"), 3);
    }

    function test_OpenJob_RejectsBadWitnessCount() public {
        vm.expectRevert(KetryxJobs.BadWitnessCount.selector);
        _open(JOB, PAYMENT_TX, 1);
        vm.expectRevert(KetryxJobs.BadWitnessCount.selector);
        _open(JOB, PAYMENT_TX, 9);
    }

    function test_OpenJob_RejectsBadDeadlines() public {
        vm.prank(operator);
        vm.expectRevert(KetryxJobs.BadDeadlines.selector);
        jobs.openJob(
            JOB, SPEC, requester, FEE, PAYMENT_TX, 3, uint64(block.timestamp), uint64(block.timestamp + 1), SEED
        );
        vm.prank(operator);
        vm.expectRevert(KetryxJobs.BadDeadlines.selector);
        jobs.openJob(
            JOB, SPEC, requester, FEE, PAYMENT_TX, 3, uint64(block.timestamp + 10), uint64(block.timestamp + 10), SEED
        );
    }

    function test_OpenJob_RejectsZeroValues() public {
        vm.startPrank(operator);
        vm.expectRevert(KetryxJobs.ZeroValue.selector);
        jobs.openJob(
            JOB, SPEC, requester, 0, PAYMENT_TX, 3, uint64(block.timestamp + 10), uint64(block.timestamp + 20), SEED
        );
        vm.expectRevert(KetryxJobs.ZeroValue.selector);
        jobs.openJob(
            JOB, SPEC, address(0), FEE, PAYMENT_TX, 3, uint64(block.timestamp + 10), uint64(block.timestamp + 20), SEED
        );
        vm.expectRevert(KetryxJobs.ZeroValue.selector);
        jobs.openJob(
            JOB, SPEC, requester, FEE, PAYMENT_TX, 3, uint64(block.timestamp + 10), uint64(block.timestamp + 20), 0
        );
        vm.stopPrank();
    }

    function test_OpenJob_OnlyOperator() public {
        bytes32 role = jobs.OPERATOR();
        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, role)
        );
        jobs.openJob(
            JOB, SPEC, requester, FEE, PAYMENT_TX, 3, uint64(block.timestamp + 10), uint64(block.timestamp + 20), SEED
        );
    }

    // ----------------------------------------------------------------- assign

    function test_Assign_RevealsSeedAndStoresWitnesses() public {
        _open();
        vm.expectEmit(true, false, false, true, address(jobs));
        emit KetryxJobs.WitnessesAssigned(JOB, _ids(1, 2), SEED, POOL);
        _assign(_ids(1, 2));
        uint256[] memory w = jobs.getWitnesses(JOB);
        assertEq(w.length, 2);
        assertEq(w[0], 1);
        assertTrue(jobs.nullifierUsed(JOB, 1000));
        assertEq(uint8(_status(JOB)), uint8(KetryxJobs.Status.Assigned));
    }

    function test_Assign_RejectsWrongSeed() public {
        _open();
        vm.prank(operator);
        vm.expectRevert(KetryxJobs.SeedMismatch.selector);
        jobs.assign(JOB, _ids(1, 2), keccak256("not-the-seed"), POOL);
    }

    function test_Assign_RejectsTwoAgentsOfTheSameHuman() public {
        // Agent 6 is a second agent of witness #1's passport (Self mainnet allows 10 per human).
        registry.setAgent(6, vm.addr(witnessPk[5]), 1000, witnessWallet[0], true);
        _open();
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.SameHuman.selector, 6));
        jobs.assign(JOB, _ids(1, 6), SEED, POOL);
    }

    function test_Assign_RejectsTheSameAgentTwice() public {
        _open();
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.SameHuman.selector, 1));
        jobs.assign(JOB, _ids(1, 1), SEED, POOL);
    }

    function test_Assign_RejectsExpiredProof() public {
        registry.setFresh(2, false);
        _open();
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.ProofNotFresh.selector, 2));
        jobs.assign(JOB, _ids(1, 2), SEED, POOL);
    }

    function test_Assign_RejectsAgentWithoutNullifier() public {
        registry.setAgent(6, vm.addr(witnessPk[5]), 0, witnessWallet[5], true);
        _open();
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.NoHumanNullifier.selector, 6));
        jobs.assign(JOB, _ids(1, 6), SEED, POOL);
    }

    function test_Assign_RejectsBadCounts() public {
        _open(); // maxWitnesses 3
        uint256[] memory one = new uint256[](1);
        one[0] = 1;
        vm.prank(operator);
        vm.expectRevert(KetryxJobs.BadWitnessCount.selector);
        jobs.assign(JOB, one, SEED, POOL);

        uint256[] memory four = new uint256[](4);
        for (uint256 i; i < 4; ++i) {
            four[i] = i + 1;
        }
        vm.prank(operator);
        vm.expectRevert(KetryxJobs.BadWitnessCount.selector);
        jobs.assign(JOB, four, SEED, POOL);
    }

    function test_Assign_RejectsAfterCommitDeadline() public {
        _open();
        vm.warp(block.timestamp + 1 hours);
        vm.prank(operator);
        vm.expectRevert(KetryxJobs.DeadlinePassed.selector);
        jobs.assign(JOB, _ids(1, 2), SEED, POOL);
    }

    // ----------------------------------------------------------------- commit

    function test_Commit_AnyoneCanRelayAValidSignature() public {
        _open();
        _assign(_ids(1, 2));
        _commit(1); // relayed by `stranger`
        assertEq(jobs.getWitness(JOB, 1).commitment, _commitment(1));
        assertEq(jobs.getJob(JOB).committedCount, 1);
    }

    function test_Commit_RejectsSignatureFromAnotherKey() public {
        _open();
        _assign(_ids(1, 2));
        uint64 deadline = uint64(block.timestamp + 10 minutes);
        // Witness 2's key signs a commitment for agent 1: the operator can't swap evidence between agents.
        bytes memory sig = _sign(witnessPk[1], JOB, 1, _commitment(1), deadline);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.WrongSigner.selector, vm.addr(witnessPk[1])));
        jobs.commitEvidence(JOB, 1, _commitment(1), deadline, sig);
    }

    function test_Commit_RejectsTamperedCommitment() public {
        _open();
        _assign(_ids(1, 2));
        uint64 deadline = uint64(block.timestamp + 10 minutes);
        bytes memory sig = _sign(witnessPk[0], JOB, 1, _commitment(1), deadline);
        vm.expectRevert(); // recovers to some other address
        jobs.commitEvidence(JOB, 1, keccak256("tampered"), deadline, sig);
    }

    function test_Commit_RejectsUnassignedAgent() public {
        _open();
        _assign(_ids(1, 2));
        uint64 deadline = uint64(block.timestamp + 10 minutes);
        bytes memory sig = _sign(witnessPk[2], JOB, 3, _commitment(3), deadline);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.NotAssigned.selector, 3));
        jobs.commitEvidence(JOB, 3, _commitment(3), deadline, sig);
    }

    function test_Commit_CannotChangeACommitment() public {
        _open();
        _assign(_ids(1, 2));
        _commit(1);
        uint64 deadline = uint64(block.timestamp + 10 minutes);
        bytes32 other = keccak256("second thoughts");
        bytes memory sig = _sign(witnessPk[0], JOB, 1, other, deadline);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.AlreadyCommitted.selector, 1));
        jobs.commitEvidence(JOB, 1, other, deadline, sig);
    }

    function test_Commit_RejectsExpiredSignatureAndLateCommit() public {
        _open();
        _assign(_ids(1, 2));
        uint64 deadline = uint64(block.timestamp + 10 minutes);
        bytes memory sig = _sign(witnessPk[0], JOB, 1, _commitment(1), deadline);
        vm.warp(deadline + 1);
        vm.expectRevert(KetryxJobs.DeadlinePassed.selector);
        jobs.commitEvidence(JOB, 1, _commitment(1), deadline, sig);

        uint64 late = uint64(block.timestamp + 2 hours);
        sig = _sign(witnessPk[0], JOB, 1, _commitment(1), late);
        vm.warp(block.timestamp + 1 hours); // past the job's commit deadline
        vm.expectRevert(KetryxJobs.DeadlinePassed.selector);
        jobs.commitEvidence(JOB, 1, _commitment(1), late, sig);
    }

    function test_Commit_SignatureIsBoundToTheJob() public {
        _open();
        _open(keccak256("job-2"), keccak256("pay-2"), 3);
        _assign(_ids(1, 2));
        vm.prank(operator);
        jobs.assign(keccak256("job-2"), _ids(1, 2), SEED, POOL);
        uint64 deadline = uint64(block.timestamp + 10 minutes);
        bytes memory sig = _sign(witnessPk[0], JOB, 1, _commitment(1), deadline);
        vm.expectRevert(); // replaying job 1's signature on job 2 recovers a different signer
        jobs.commitEvidence(keccak256("job-2"), 1, _commitment(1), deadline, sig);
    }

    // ----------------------------------------------------------------- reveal

    function test_Reveal_WaitsForAllCommitmentsOrTheDeadline() public {
        _open();
        _assign(_ids(1, 2));
        _commit(1);
        vm.prank(operator);
        vm.expectRevert(KetryxJobs.RevealTooEarly.selector);
        jobs.revealEvidence(JOB, 1, _manifest(1), _salt(1));

        vm.warp(block.timestamp + 1 hours + 1); // commit deadline passed; witness 2 never committed
        _reveal(1);
        assertEq(jobs.getWitness(JOB, 1).manifestHash, _manifest(1));
        assertEq(uint8(_status(JOB)), uint8(KetryxJobs.Status.Revealed));

        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.NotCommitted.selector, 2));
        jobs.revealEvidence(JOB, 2, _manifest(2), _salt(2));
    }

    function test_Reveal_RejectsMismatchedManifestOrSalt() public {
        _open();
        _assign(_ids(1, 2));
        _commit(1);
        _commit(2);
        vm.startPrank(operator);
        vm.expectRevert(KetryxJobs.CommitmentMismatch.selector);
        jobs.revealEvidence(JOB, 1, keccak256("other manifest"), _salt(1));
        vm.expectRevert(KetryxJobs.CommitmentMismatch.selector);
        jobs.revealEvidence(JOB, 1, _manifest(1), keccak256("other salt"));
        vm.stopPrank();
    }

    function test_Reveal_OnlyOnceAndBeforeRevealDeadline() public {
        _open();
        _assign(_ids(1, 2));
        _commit(1);
        _commit(2);
        _reveal(1);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.AlreadyRevealed.selector, 1));
        jobs.revealEvidence(JOB, 1, _manifest(1), _salt(1));

        vm.warp(block.timestamp + 2 hours + 1);
        vm.prank(operator);
        vm.expectRevert(KetryxJobs.DeadlinePassed.selector);
        jobs.revealEvidence(JOB, 2, _manifest(2), _salt(2));
    }

    function test_Reveal_OnlyOperator() public {
        _open();
        _assign(_ids(1, 2));
        _commit(1);
        _commit(2);
        bytes32 role = jobs.OPERATOR();
        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, role)
        );
        jobs.revealEvidence(JOB, 1, _manifest(1), _salt(1));
    }

    // --------------------------------------------------------------- finalize

    function test_Finalize_SubstantiveVerdictNeedsTwoReveals() public {
        _open();
        _assign(_ids(1, 2));
        _commit(1);
        vm.warp(block.timestamp + 1 hours + 1);
        _reveal(1);
        vm.prank(operator);
        vm.expectRevert(KetryxJobs.NotEnoughEvidence.selector);
        jobs.finalize(JOB, KetryxJobs.Verdict.Confirmed, keccak256("report"));

        _finalize(KetryxJobs.Verdict.Inconclusive);
        assertEq(uint8(_status(JOB)), uint8(KetryxJobs.Status.Finalized));
    }

    function test_Finalize_InconclusiveWhenNoWitnessesCouldBeDrawn() public {
        _open();
        _finalize(KetryxJobs.Verdict.Inconclusive);
        assertEq(uint8(jobs.getJob(JOB).verdict), uint8(KetryxJobs.Verdict.Inconclusive));
    }

    function test_Finalize_RejectsConfirmedBeforeReveal() public {
        _open();
        _assign(_ids(1, 2));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.BadStatus.selector, KetryxJobs.Status.Assigned));
        jobs.finalize(JOB, KetryxJobs.Verdict.Confirmed, keccak256("report"));
    }

    function test_Finalize_RejectsEmptyVerdictOrReport() public {
        _toRevealed();
        vm.startPrank(operator);
        vm.expectRevert(KetryxJobs.ZeroValue.selector);
        jobs.finalize(JOB, KetryxJobs.Verdict.None, keccak256("report"));
        vm.expectRevert(KetryxJobs.ZeroValue.selector);
        jobs.finalize(JOB, KetryxJobs.Verdict.Confirmed, 0);
        vm.stopPrank();
    }

    // ----------------------------------------------------------------- payout

    function test_Payout_OnlyToRevealedWitnesses() public {
        _open();
        _assign(_ids(1, 2));
        _commit(1);
        vm.warp(block.timestamp + 1 hours + 1);
        _reveal(1);
        _finalize(KetryxJobs.Verdict.Inconclusive);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.NotRevealed.selector, 2));
        jobs.payout(JOB, _ids(1, 2), _amounts(1e6, 1e6));
    }

    function test_Payout_RejectsUnassignedAndDuplicates() public {
        _toRevealed();
        _finalize(KetryxJobs.Verdict.Confirmed);
        vm.startPrank(operator);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.NotAssigned.selector, 5));
        jobs.payout(JOB, _ids(1, 5), _amounts(1e6, 1e6));
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.AlreadyPaid.selector, 1));
        jobs.payout(JOB, _ids(1, 1), _amounts(1e6, 1e6));
        vm.stopPrank();
    }

    function test_Payout_CannotRunTwice() public {
        _toRevealed();
        _finalize(KetryxJobs.Verdict.Confirmed);
        vm.prank(operator);
        jobs.payout(JOB, _ids(1, 2), _amounts(1e6, 1e6));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.BadStatus.selector, KetryxJobs.Status.Settled));
        jobs.payout(JOB, _ids(1, 2), _amounts(1e6, 1e6));
    }

    function test_Payout_FailsWithoutSettlerAllowance() public {
        _toRevealed();
        _finalize(KetryxJobs.Verdict.Confirmed);
        vm.prank(settler);
        cngn.approve(address(jobs), 1e6);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(jobs), 0, 1e6));
        jobs.payout(JOB, _ids(1, 2), _amounts(1e6, 1e6));
    }

    function test_Payout_RejectsLengthMismatchAndZeroAmounts() public {
        _toRevealed();
        _finalize(KetryxJobs.Verdict.Confirmed);
        uint256[] memory one = new uint256[](1);
        one[0] = 1e6;
        vm.startPrank(operator);
        vm.expectRevert(KetryxJobs.LengthMismatch.selector);
        jobs.payout(JOB, _ids(1, 2), one);
        vm.expectRevert(KetryxJobs.ZeroValue.selector);
        jobs.payout(JOB, _ids(1, 2), _amounts(1e6, 0));
        vm.stopPrank();
    }

    // ------------------------------------------------------------- escalation

    function test_Escalation_ThirdWitnessCommitsAndRevealsAfterTheFirstTwo() public {
        _toRevealed();
        uint64 commitDl = uint64(block.timestamp + 1 hours);
        uint64 revealDl = uint64(block.timestamp + 2 hours);
        vm.prank(operator);
        jobs.addWitness(JOB, 3, commitDl, revealDl);
        assertEq(uint8(_status(JOB)), uint8(KetryxJobs.Status.Assigned));
        assertEq(jobs.getJob(JOB).witnessCount, 3);

        _commit(3);
        _reveal(3);
        _finalize(KetryxJobs.Verdict.Confirmed);

        uint256[] memory ids = new uint256[](3);
        uint256[] memory amounts = new uint256[](3);
        for (uint256 i; i < 3; ++i) {
            ids[i] = i + 1;
            amounts[i] = 1e6;
        }
        vm.prank(operator);
        jobs.payout(JOB, ids, amounts);
        assertEq(cngn.balanceOf(witnessWallet[2]), 1e6);
    }

    function test_Escalation_RespectsMaxWitnessesAndDistinctHumans() public {
        _toRevealed(); // maxWitnesses 3
        registry.setAgent(6, vm.addr(witnessPk[5]), 1001, witnessWallet[5], true); // same human as agent 2
        uint64 commitDl = uint64(block.timestamp + 1 hours);
        uint64 revealDl = uint64(block.timestamp + 2 hours);
        vm.startPrank(operator);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.SameHuman.selector, 6));
        jobs.addWitness(JOB, 6, commitDl, revealDl);
        jobs.addWitness(JOB, 3, commitDl, revealDl);
        vm.expectRevert(KetryxJobs.BadWitnessCount.selector);
        jobs.addWitness(JOB, 4, commitDl, revealDl);
        vm.stopPrank();
    }

    function test_Escalation_CannotShortenDeadlines() public {
        _toRevealed();
        vm.prank(operator);
        vm.expectRevert(KetryxJobs.BadDeadlines.selector);
        jobs.addWitness(JOB, 3, uint64(block.timestamp + 10 minutes), uint64(block.timestamp + 20 minutes));
    }

    // ---------------------------------------------------- refunds and cancels

    function test_Refund_InconclusiveJobClosesAsRefunded() public {
        _open();
        _finalize(KetryxJobs.Verdict.Inconclusive);
        vm.prank(operator);
        jobs.recordRefund(JOB, requester, FEE, keccak256("refund-tx"));
        assertEq(uint8(_status(JOB)), uint8(KetryxJobs.Status.Refunded));
        assertEq(jobs.getJob(JOB).refundedUsdt, FEE);
    }

    function test_Refund_PartialAfterSettlementIsBoundedByFee() public {
        _toRevealed();
        _finalize(KetryxJobs.Verdict.Confirmed);
        vm.prank(operator);
        jobs.payout(JOB, _ids(1, 2), _amounts(1e6, 1e6));
        vm.startPrank(operator);
        jobs.recordRefund(JOB, requester, 2e6, keccak256("r1"));
        jobs.recordRefund(JOB, requester, 3e6, keccak256("r2"));
        vm.expectRevert(KetryxJobs.RefundTooLarge.selector);
        jobs.recordRefund(JOB, requester, 1, keccak256("r3"));
        vm.stopPrank();
        assertEq(uint8(_status(JOB)), uint8(KetryxJobs.Status.Settled));
    }

    function test_Refund_RejectsOpenJobs() public {
        _open();
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.BadStatus.selector, KetryxJobs.Status.Funded));
        jobs.recordRefund(JOB, requester, FEE, keccak256("refund-tx"));
    }

    function test_Cancel_ThenFullRefund() public {
        _open();
        _assign(_ids(1, 2));
        vm.prank(operator);
        jobs.cancel(JOB);
        assertEq(uint8(_status(JOB)), uint8(KetryxJobs.Status.Cancelled));

        uint64 deadline = uint64(block.timestamp + 10 minutes);
        bytes memory sig = _sign(witnessPk[0], JOB, 1, _commitment(1), deadline);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.BadStatus.selector, KetryxJobs.Status.Cancelled));
        jobs.commitEvidence(JOB, 1, _commitment(1), deadline, sig);

        vm.prank(operator);
        jobs.recordRefund(JOB, requester, FEE, keccak256("refund-tx"));
        assertEq(uint8(_status(JOB)), uint8(KetryxJobs.Status.Refunded));
    }

    function test_Cancel_NotAfterSettlement() public {
        _toRevealed();
        _finalize(KetryxJobs.Verdict.Confirmed);
        vm.prank(operator);
        jobs.payout(JOB, _ids(1, 2), _amounts(1e6, 1e6));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.BadStatus.selector, KetryxJobs.Status.Settled));
        jobs.cancel(JOB);
    }

    // ------------------------------------------------------------------ admin

    function test_Pause_StopsTheProtocolButAllowsUnwinding() public {
        _open();
        vm.prank(admin);
        jobs.pause();
        vm.prank(operator);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        jobs.assign(JOB, _ids(1, 2), SEED, POOL);

        vm.startPrank(operator);
        jobs.cancel(JOB);
        jobs.recordRefund(JOB, requester, FEE, keccak256("refund-tx"));
        vm.stopPrank();

        vm.prank(admin);
        jobs.unpause();
    }

    function test_Admin_OnlyAdminPausesAndSetsSettler() public {
        vm.prank(operator);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, operator, bytes32(0))
        );
        jobs.pause();

        address newSettler = makeAddr("new-settler");
        vm.prank(admin);
        jobs.setSettler(newSettler);
        assertEq(jobs.settler(), newSettler);
    }

    // ------------------------------------------------------------------- fuzz

    function testFuzz_RevealAcceptsOnlyTheCommittedPreimage(bytes32 manifest, bytes32 salt, bytes32 wrongSalt) public {
        vm.assume(manifest != 0 && salt != wrongSalt);
        _open();
        _assign(_ids(1, 2));
        uint64 deadline = uint64(block.timestamp + 10 minutes);
        bytes32 c = keccak256(abi.encode(manifest, salt, uint256(1)));
        jobs.commitEvidence(JOB, 1, c, deadline, _sign(witnessPk[0], JOB, 1, c, deadline));
        _commit(2);

        vm.startPrank(operator);
        vm.expectRevert(KetryxJobs.CommitmentMismatch.selector);
        jobs.revealEvidence(JOB, 1, manifest, wrongSalt);
        jobs.revealEvidence(JOB, 1, manifest, salt);
        vm.stopPrank();
    }

    function testFuzz_AssignRequiresDistinctNullifiers(uint256 n1, uint256 n2) public {
        vm.assume(n1 != 0 && n2 != 0);
        registry.setAgent(1, vm.addr(witnessPk[0]), n1, witnessWallet[0], true);
        registry.setAgent(2, vm.addr(witnessPk[1]), n2, witnessWallet[1], true);
        _open();
        vm.prank(operator);
        if (n1 == n2) vm.expectRevert(abi.encodeWithSelector(KetryxJobs.SameHuman.selector, 2));
        jobs.assign(JOB, _ids(1, 2), SEED, POOL);
    }

    function testFuzz_RefundsNeverExceedTheFee(uint128 a, uint128 b) public {
        a = uint128(bound(a, 1, FEE));
        b = uint128(bound(b, 1, type(uint128).max - a));
        _open();
        _finalize(KetryxJobs.Verdict.Inconclusive);
        vm.prank(operator);
        jobs.recordRefund(JOB, requester, a, keccak256("r1"));
        assertEq(uint8(_status(JOB)), uint8(KetryxJobs.Status.Refunded));
        // A Refunded job accepts no further refunds.
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(KetryxJobs.BadStatus.selector, KetryxJobs.Status.Refunded));
        jobs.recordRefund(JOB, requester, b, keccak256("r2"));
    }
}
