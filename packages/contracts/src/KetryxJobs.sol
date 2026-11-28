// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ISelfAgentRegistry} from "./ISelfAgentRegistry.sol";

/// @title KetryxJobs
/// @notice Onchain record of Ketryx verification jobs: the paid fee, the committed random draw,
///         witnesses that are provably distinct Self-verified humans, their evidence commitments
///         and reveals, the verdict, and cNGN payouts to each witness's own wallet.
/// @dev SPEC v1.1 §7. The contract never holds USD₮: requesters pay TREASURY over x402 and the
///      fee is recorded here. cNGN for payouts is pulled from SETTLER (which runs the Textile swap).
///      Trust model (§6.0): the operator is trusted to run the draw and relay witness signatures;
///      this contract makes it impossible for the operator to (a) assign two agents of the same
///      human to one job, (b) assign an agent whose Self proof has expired, (c) accept evidence
///      not signed by the assigned agent key, (d) change a commitment, (e) reveal evidence that
///      doesn't match its commitment, (f) pay a witness twice, or (g) pay anyone but the
///      witness agent's owner, i.e. the human's own wallet in Self `linked` mode.
contract KetryxJobs is EIP712, AccessControl, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    // ------------------------------------------------------------------ types

    enum Status {
        None,
        Funded,
        Assigned,
        Revealed,
        Finalized,
        Settled,
        Refunded,
        Cancelled
    }

    enum Verdict {
        None,
        Confirmed,
        NotConfirmed,
        Disputed,
        Inconclusive
    }

    struct Job {
        bytes32 specHash;
        bytes32 paymentTx; // x402 settlement tx hash that paid TREASURY
        bytes32 seedCommit; // keccak256(serverSeed)
        bytes32 poolHash; // hash of the eligible pool snapshot used for the draw
        bytes32 reportHash; // keccak256 of the canonical report JSON
        address requester;
        uint128 feeUsdt;
        uint128 refundedUsdt;
        uint64 commitDeadline;
        uint64 revealDeadline;
        uint8 maxWitnesses;
        uint8 witnessCount;
        uint8 committedCount;
        uint8 revealedCount;
        Status status;
        Verdict verdict;
    }

    struct Witness {
        bool assigned;
        bool paid;
        bytes32 commitment;
        bytes32 manifestHash;
    }

    // -------------------------------------------------------------- constants

    bytes32 public constant OPERATOR = keccak256("OPERATOR");
    bytes32 public constant COMMIT_TYPEHASH =
        keccak256("Commit(bytes32 jobId,uint256 agentId,bytes32 commitment,uint64 deadline)");
    uint8 public constant MIN_WITNESSES = 2;
    uint8 public constant MAX_WITNESSES = 8;

    IERC20 public immutable CNGN;
    ISelfAgentRegistry public immutable SELF;

    // ------------------------------------------------------------------ state

    address public settler;

    mapping(bytes32 jobId => Job) private _jobs;
    mapping(bytes32 jobId => uint256[]) private _witnessesOf;
    mapping(bytes32 jobId => mapping(uint256 agentId => Witness)) private _witness;
    mapping(bytes32 jobId => mapping(uint256 nullifier => bool)) public nullifierUsed;
    mapping(bytes32 paymentTx => bool) public paymentRecorded;

    // ----------------------------------------------------------------- events

    event JobOpened(
        bytes32 indexed jobId, address indexed requester, uint256 feeUsdt, bytes32 specHash, bytes32 paymentTx
    );
    event WitnessesAssigned(bytes32 indexed jobId, uint256[] agentIds, bytes32 serverSeed, bytes32 poolHash);
    event WitnessAdded(bytes32 indexed jobId, uint256 indexed agentId, uint64 commitDeadline, uint64 revealDeadline);
    event EvidenceCommitted(bytes32 indexed jobId, uint256 indexed agentId, bytes32 commitment);
    event EvidenceRevealed(bytes32 indexed jobId, uint256 indexed agentId, bytes32 manifestHash);
    event JobFinalized(bytes32 indexed jobId, Verdict verdict, bytes32 reportHash);
    event WitnessPaid(bytes32 indexed jobId, uint256 indexed agentId, address to, uint256 cngn);
    event JobRefunded(bytes32 indexed jobId, address to, uint256 usdt, bytes32 refundTx);
    event JobCancelled(bytes32 indexed jobId);
    event SettlerUpdated(address settler);

    // ----------------------------------------------------------------- errors

    error ZeroValue();
    error BadStatus(Status actual);
    error JobExists();
    error PaymentAlreadyRecorded();
    error BadWitnessCount();
    error BadDeadlines();
    error SeedMismatch();
    error ProofNotFresh(uint256 agentId);
    error NoHumanNullifier(uint256 agentId);
    error SameHuman(uint256 agentId);
    error NotAssigned(uint256 agentId);
    error AlreadyCommitted(uint256 agentId);
    error NotCommitted(uint256 agentId);
    error AlreadyRevealed(uint256 agentId);
    error NotRevealed(uint256 agentId);
    error AlreadyPaid(uint256 agentId);
    error DeadlinePassed();
    error RevealTooEarly();
    error WrongSigner(address signer);
    error CommitmentMismatch();
    error NotEnoughEvidence();
    error LengthMismatch();
    error RefundTooLarge();
    error NoOwner(uint256 agentId);

    // ------------------------------------------------------------ constructor

    constructor(address admin, address operator, IERC20 cngn, ISelfAgentRegistry self, address settler_)
        EIP712("Ketryx", "1")
    {
        if (
            admin == address(0) || operator == address(0) || address(cngn) == address(0) || address(self) == address(0)
                || settler_ == address(0)
        ) revert ZeroValue();
        CNGN = cngn;
        SELF = self;
        settler = settler_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(OPERATOR, operator);
        emit SettlerUpdated(settler_);
    }

    // ------------------------------------------------------------------ admin

    function setSettler(address settler_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (settler_ == address(0)) revert ZeroValue();
        settler = settler_;
        emit SettlerUpdated(settler_);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    // -------------------------------------------------------------- lifecycle

    /// @notice Records a job paid over x402. Moves no tokens.
    function openJob(
        bytes32 jobId,
        bytes32 specHash,
        address requester,
        uint128 feeUsdt,
        bytes32 paymentTx,
        uint8 maxWitnesses,
        uint64 commitDeadline,
        uint64 revealDeadline,
        bytes32 seedCommit
    ) external onlyRole(OPERATOR) whenNotPaused {
        if (jobId == 0 || specHash == 0 || paymentTx == 0 || seedCommit == 0 || feeUsdt == 0) {
            revert ZeroValue();
        }
        if (requester == address(0)) revert ZeroValue();
        if (_jobs[jobId].status != Status.None) revert JobExists();
        if (paymentRecorded[paymentTx]) revert PaymentAlreadyRecorded();
        if (maxWitnesses < MIN_WITNESSES || maxWitnesses > MAX_WITNESSES) revert BadWitnessCount();
        if (commitDeadline <= block.timestamp || revealDeadline <= commitDeadline) revert BadDeadlines();

        paymentRecorded[paymentTx] = true;
        Job storage j = _jobs[jobId];
        j.specHash = specHash;
        j.paymentTx = paymentTx;
        j.seedCommit = seedCommit;
        j.requester = requester;
        j.feeUsdt = feeUsdt;
        j.maxWitnesses = maxWitnesses;
        j.commitDeadline = commitDeadline;
        j.revealDeadline = revealDeadline;
        j.status = Status.Funded;

        emit JobOpened(jobId, requester, feeUsdt, specHash, paymentTx);
    }

    /// @notice Reveals the server seed and records the drawn witnesses. Each must have a fresh Self
    ///         proof and a different human nullifier: distinct humans are enforced here, onchain.
    function assign(bytes32 jobId, uint256[] calldata agentIds, bytes32 serverSeed, bytes32 poolHash)
        external
        onlyRole(OPERATOR)
        whenNotPaused
    {
        Job storage j = _requireStatus(jobId, Status.Funded);
        if (keccak256(abi.encodePacked(serverSeed)) != j.seedCommit) revert SeedMismatch();
        if (poolHash == 0) revert ZeroValue();
        uint256 n = agentIds.length;
        if (n < MIN_WITNESSES || n > j.maxWitnesses) revert BadWitnessCount();
        if (block.timestamp >= j.commitDeadline) revert DeadlinePassed();

        for (uint256 i; i < n; ++i) {
            _addWitness(jobId, agentIds[i]);
        }
        // casting to 'uint8' is safe because n <= maxWitnesses <= MAX_WITNESSES (8)
        // forge-lint: disable-next-line(unsafe-typecast)
        j.witnessCount = uint8(n);
        j.poolHash = poolHash;
        j.status = Status.Assigned;

        emit WitnessesAssigned(jobId, agentIds, serverSeed, poolHash);
    }

    /// @notice Escalation or replacement: adds one witness (drawn from the same committed seed)
    ///         and extends the deadlines so the new witness can commit and reveal.
    function addWitness(bytes32 jobId, uint256 agentId, uint64 commitDeadline, uint64 revealDeadline)
        external
        onlyRole(OPERATOR)
        whenNotPaused
    {
        Job storage j = _jobs[jobId];
        if (j.status != Status.Assigned && j.status != Status.Revealed) revert BadStatus(j.status);
        if (j.witnessCount >= j.maxWitnesses) revert BadWitnessCount();
        if (commitDeadline <= block.timestamp || revealDeadline <= commitDeadline) revert BadDeadlines();
        if (commitDeadline < j.commitDeadline || revealDeadline < j.revealDeadline) revert BadDeadlines();

        _addWitness(jobId, agentId);
        j.witnessCount += 1;
        j.commitDeadline = commitDeadline;
        j.revealDeadline = revealDeadline;
        j.status = Status.Assigned;

        emit WitnessAdded(jobId, agentId, commitDeadline, revealDeadline);
    }

    /// @notice Stores a witness's evidence commitment. Anyone may relay it; the EIP-712 signature
    ///         must come from the key registered in Self for `agentId`.
    function commitEvidence(bytes32 jobId, uint256 agentId, bytes32 commitment, uint64 deadline, bytes calldata sig)
        external
        whenNotPaused
    {
        Job storage j = _requireStatus(jobId, Status.Assigned);
        Witness storage w = _witness[jobId][agentId];
        if (!w.assigned) revert NotAssigned(agentId);
        if (w.commitment != 0) revert AlreadyCommitted(agentId);
        if (commitment == 0) revert ZeroValue();
        if (block.timestamp > deadline || block.timestamp > j.commitDeadline) revert DeadlinePassed();

        address signer = ECDSA.recover(commitDigest(jobId, agentId, commitment, deadline), sig);
        if (SELF.getAgentId(bytes32(uint256(uint160(signer)))) != agentId) revert WrongSigner(signer);

        w.commitment = commitment;
        j.committedCount += 1;
        emit EvidenceCommitted(jobId, agentId, commitment);
    }

    /// @notice Publishes a witness's manifest hash and salt. Only once every witness has committed
    ///         or the commit deadline has passed, and only if it matches the commitment.
    function revealEvidence(bytes32 jobId, uint256 agentId, bytes32 manifestHash, bytes32 salt)
        external
        onlyRole(OPERATOR)
        whenNotPaused
    {
        Job storage j = _jobs[jobId];
        if (j.status != Status.Assigned && j.status != Status.Revealed) revert BadStatus(j.status);
        Witness storage w = _witness[jobId][agentId];
        if (!w.assigned) revert NotAssigned(agentId);
        if (w.commitment == 0) revert NotCommitted(agentId);
        if (w.manifestHash != 0) revert AlreadyRevealed(agentId);
        if (j.committedCount < j.witnessCount && block.timestamp <= j.commitDeadline) revert RevealTooEarly();
        if (block.timestamp > j.revealDeadline) revert DeadlinePassed();
        if (manifestHash == 0) revert ZeroValue();
        if (keccak256(abi.encode(manifestHash, salt, agentId)) != w.commitment) revert CommitmentMismatch();

        w.manifestHash = manifestHash;
        j.revealedCount += 1;
        j.status = Status.Revealed;
        emit EvidenceRevealed(jobId, agentId, manifestHash);
    }

    /// @notice Records the verdict and the hash of the private report. A substantive verdict needs
    ///         at least two revealed submissions; INCONCLUSIVE can close any open job.
    function finalize(bytes32 jobId, Verdict verdict, bytes32 reportHash) external onlyRole(OPERATOR) whenNotPaused {
        Job storage j = _jobs[jobId];
        Status s = j.status;
        if (verdict == Verdict.None || reportHash == 0) revert ZeroValue();
        if (verdict == Verdict.Inconclusive) {
            if (s != Status.Funded && s != Status.Assigned && s != Status.Revealed) revert BadStatus(s);
        } else {
            if (s != Status.Revealed) revert BadStatus(s);
            if (j.revealedCount < MIN_WITNESSES) revert NotEnoughEvidence();
        }
        j.verdict = verdict;
        j.reportHash = reportHash;
        j.status = Status.Finalized;
        emit JobFinalized(jobId, verdict, reportHash);
    }

    /// @notice Pays witnesses in cNGN, pulled from SETTLER. Each recipient is the agent NFT owner
    ///         in the Self registry (the human's own wallet), so the operator cannot redirect pay.
    function payout(bytes32 jobId, uint256[] calldata agentIds, uint256[] calldata cngn)
        external
        onlyRole(OPERATOR)
        whenNotPaused
        nonReentrant
    {
        Job storage j = _requireStatus(jobId, Status.Finalized);
        uint256 n = agentIds.length;
        if (n == 0) revert ZeroValue();
        if (n != cngn.length) revert LengthMismatch();

        address from = settler;
        for (uint256 i; i < n; ++i) {
            uint256 agentId = agentIds[i];
            Witness storage w = _witness[jobId][agentId];
            if (!w.assigned) revert NotAssigned(agentId);
            if (w.manifestHash == 0) revert NotRevealed(agentId);
            if (w.paid) revert AlreadyPaid(agentId);
            if (cngn[i] == 0) revert ZeroValue();
            address to = SELF.ownerOf(agentId);
            if (to == address(0)) revert NoOwner(agentId);
            w.paid = true;
            CNGN.safeTransferFrom(from, to, cngn[i]);
            emit WitnessPaid(jobId, agentId, to, cngn[i]);
        }
        j.status = Status.Settled;
    }

    /// @notice Operator safety stop. Funds already paid to TREASURY are refunded with recordRefund.
    function cancel(bytes32 jobId) external onlyRole(OPERATOR) {
        Job storage j = _jobs[jobId];
        Status s = j.status;
        if (s != Status.Funded && s != Status.Assigned && s != Status.Revealed && s != Status.Finalized) {
            revert BadStatus(s);
        }
        j.status = Status.Cancelled;
        emit JobCancelled(jobId);
    }

    /// @notice Records a USD₮ refund paid from TREASURY (the contract holds no USD₮). Cumulative
    ///         refunds can't exceed the fee. Works while paused so jobs can be unwound.
    function recordRefund(bytes32 jobId, address to, uint128 usdt, bytes32 refundTx) external onlyRole(OPERATOR) {
        Job storage j = _jobs[jobId];
        Status s = j.status;
        bool closesJob = s == Status.Cancelled || (s == Status.Finalized && j.verdict == Verdict.Inconclusive);
        if (!closesJob && s != Status.Settled) revert BadStatus(s);
        if (to == address(0) || usdt == 0 || refundTx == 0) revert ZeroValue();
        if (uint256(j.refundedUsdt) + usdt > j.feeUsdt) revert RefundTooLarge();

        j.refundedUsdt += usdt;
        if (closesJob) j.status = Status.Refunded;
        emit JobRefunded(jobId, to, usdt, refundTx);
    }

    // ------------------------------------------------------------------ views

    /// @notice The EIP-712 digest a witness agent signs for commitEvidence.
    function commitDigest(bytes32 jobId, uint256 agentId, bytes32 commitment, uint64 deadline)
        public
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(keccak256(abi.encode(COMMIT_TYPEHASH, jobId, agentId, commitment, deadline)));
    }

    function getJob(bytes32 jobId) external view returns (Job memory) {
        return _jobs[jobId];
    }

    function getWitnesses(bytes32 jobId) external view returns (uint256[] memory) {
        return _witnessesOf[jobId];
    }

    function getWitness(bytes32 jobId, uint256 agentId) external view returns (Witness memory) {
        return _witness[jobId][agentId];
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // --------------------------------------------------------------- internal

    function _requireStatus(bytes32 jobId, Status expected) private view returns (Job storage j) {
        j = _jobs[jobId];
        if (j.status != expected) revert BadStatus(j.status);
    }

    function _addWitness(bytes32 jobId, uint256 agentId) private {
        if (agentId == 0) revert ZeroValue();
        Witness storage w = _witness[jobId][agentId];
        if (w.assigned) revert SameHuman(agentId);
        if (!SELF.isProofFresh(agentId)) revert ProofNotFresh(agentId);
        uint256 nullifier = SELF.getHumanNullifier(agentId);
        if (nullifier == 0) revert NoHumanNullifier(agentId);
        if (nullifierUsed[jobId][nullifier]) revert SameHuman(agentId);
        nullifierUsed[jobId][nullifier] = true;
        w.assigned = true;
        _witnessesOf[jobId].push(agentId);
    }
}
