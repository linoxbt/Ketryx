# Ketryx

**Build Specification v1.1**

A ground-truth network where agents buy physical-world verification from distinct, Self-verified human witnesses, settled in cNGN on Celo.

| Item | Value |
|---|---|
| Hackathon | Agents Open for Business (Celo × Loops House) |
| Target tracks | Self Agent ID: Verified Agent Payments (primary) and Stablecoin Corridors (secondary) |
| Network | Celo mainnet (chainId 42220). Development on Celo Sepolia (chainId 11142220) |
| Deadline | Mon 7 Dec 2026, 09:00 GMT (10:00 Lagos). Winners announced Fri 11 Dec |
| Builder | Lino · Mirror Labs |
| Status | v1.1, revised 28 Nov 2026 after spec review and the Phase 0 checks (supersedes v1.0 of 27 Nov) |

> **One line:** pay over x402, and Ketryx sends distinct, Self-verified humans the target didn't choose to look at a real place, compares what they saw, sends the verdict to the requester, and pays the witnesses in cNGN, with every step recorded on Celo.

Every SDK call, endpoint, contract address and limit in this document was taken from the sponsors' primary documentation on 27 Nov 2026. Anything not yet confirmed is marked **[VERIFY]** and collected in section 19. Items resolved by the Phase 0 checks on 28 Nov are marked **[VERIFIED 28 Nov]**; the evidence is in `docs/VERIFY-RESULTS.md`.

---

## What changed from v1.0

| # | Change | Sections |
|---|---|---|
| 1 | **Honest trust model.** v1 is *operator-trusted* and *trustless against witnesses and targets*. The server holds the witness agent keys, so the claim is now "provably distinct, not target-chosen, unable to copy each other", not "provably independent". | 1, 6.0, 8.3, 14 |
| 2 | **Self now decides which requester agents are *served* and *limited*,** not only which witnesses are paid. Unverified agents are capped; Self-verified agents get full access. | 2, 4.3, 8.5 |
| 3 | **New first-priority [VERIFY]:** Self mainnet registration with Nigerian e-passports on witnesses' actual phones (NFC). If it fails, the witness side fails. | 18, 19 |
| 4 | **One Textile swap per job by default.** Batching only if Textile's minimum forces it, and the KPI target is adjusted if so. | 6.8, 19, 20 |
| 5 | **No USDT escrow in the contract.** KetryxJobs records the fee and the x402 payment, and routes cNGN payouts. Removes the approve/release/refund-in-contract path. | 7 |
| 6 | **Witnesses are concentrated in 1–2 dense clusters** instead of spread across two cities. | 19, 20 |
| 7 | **Repricing:** BUILD_STAGE goes from $12 to $20 (witness from $2.50 to $4.50). Basic stays cheap for volume. | 3.3 |
| 8 | **Reports are private by default.** No public photos, no target names on the public index. Removes the defamation risk and the face-blurring work. | 8.1, 10.1, 14 |
| 9 | **Stack cut:** Next.js → Vite static app (also a MiniPay Mini App). BullMQ + Redis → pg-boss on Postgres. R2 → Supabase Storage. Witness ERC-8004 feedback becomes a stretch goal. Ramp cash-out is dropped: Textile Ramp has no NGN provider on Celo (checked 28 Nov). | 4.4, 5, 8.3, 8.6, 9, 10, 11.5, 12, 15, 16 |
| 10 | **Earlier schedule:** blocker checks on day 0, contract on mainnet Sun 29 Nov, a crude end-to-end mainnet job by Mon 30 Nov. | 18 |
| 11 | **Lender-first pitch.** A lending agent paying for a merchant shop check is the lead example of an agent buying physical verification. | 3.1, 20, 21 |
| 12 | **MiniPay as the main requester wallet** for human buyers. | 4.2, 10.1 |
| 13 | **Committed signer check** in `commitEvidence` (ecrecover + registry lookup), plus a note on Celo's 256-block `blockhash` window. | 6.3, 7.2 |
| 14 | **Phase 0 results (28 Nov):** Textile minimum is $1 (one swap per job confirmed), Ramp is not on Celo, USD₮ x402 domain is "Tether USD" v1, the Self agent-key encoding is confirmed, Self mainnet allows 10 agents per human, Nigeria has full Self support, and challenge codes use Crockford base32. | 6.4, 7.2, 8.2, 11, 19 |
| 15 | **Phase 1 contract:** `payout` pays each witness agent's Self NFT owner (the human's own wallet) instead of operator-supplied addresses; `addWitness` takes new deadlines; added `cancel`, `paymentRecorded` and `nullifierUsed`; deployments go through `deployTagged`. | 6.8, 7 |
| 16 | **Phase 2 API:** checks that can refuse an order run before the 402 challenge; a job is paid only in x402's afterSettle hook; human sessions via `POST /v1/session`; access tokens via `?k=` or header; Self verifier replay cache keyed by signature; schema notes. | 8.1, 8.4, 8.5, 13 |

---

## Contents

1. Executive summary
2. Hackathon requirements mapped to Ketryx
3. Product definition
4. User journeys
5. System architecture and tech stack
6. Verification protocol
7. Smart contracts
8. Backend services and API
9. Witness app (Telegram bot + Mini App)
10. Requester surfaces: web / MiniPay, x402 API, MCP server, buy listing
11. Integration reference
12. MCP servers, CLIs and developer tooling
13. Data model
14. Security, privacy and safety
15. Accounts, keys and environment variables
16. Repository layout
17. Testing strategy
18. Build plan: 9 days
19. Risks, open questions and [VERIFY] items
20. Traction plan and KPIs
21. Demo script
22. Submission checklist
23. Sources

---

## 1. Executive summary

**The problem.** In Nigeria, the trust gap is physical. Does the shop exist? Is the stock really there? Has the house been built? Is the business at this address? Today people rely on a relative, an agent or a surveyor, any of whom can be bought, and fake photos cost nothing.

**The insight.** Real-world verification fails because a fraudster can supply their own "independent" checkers. Ketryx makes the key parts of independence provable onchain:

- **Distinct humans:** every witness is a Self Agent ID bound to a passport proof. The contract checks onchain that the witnesses on a job have different human nullifiers.
- **Not chosen by the target:** witnesses are drawn at random from a committed seed, so the party being checked can't pick them.
- **Can't copy each other:** each witness commits a hash of their evidence before anyone reveals.
- **Can't reuse old photos:** each witness gets a unique challenge code, handwritten on paper, that must appear in frame.
- **Paid only for valid work:** valid submissions are paid in cNGN. Fraud earns nothing and damages the witness's reputation.

**What is and isn't proven (v1).** These guarantees hold against witnesses and targets. In v1 they do **not** hold against the operator: Ketryx holds the witness agent keys (encrypted) and controls the eligible pool, so the operator is trusted. Section 6.0 states the trust model; v2 moves keys onto the witness's device.

**The product.** Requesters (people, or other agents over x402) order a check. By default two witnesses go, and a third is added only if the first two disagree. Fixed rule-based checks plus a vision model produce a verdict, delivered privately to the requester. Each job's payout goes through one tagged Textile FX swap (USD₮ to cNGN).

**Who pays first.** Lenders. Nigerian microlenders and BNPL firms already pay field agents to confirm that a merchant's shop exists before lending. A lending agent buying a $5 shop check over x402 is the clearest case of an agent buying ground truth. Diaspora families checking a build and online shoppers checking a vendor are the human requesters.

**Why it wins.** Without Self Agent ID there is no product, not just a missing feature: Self decides which witnesses get paid and which requester agents get served or limited. Every job produces the evidence judges score: an independent paying requester, two or three distinct paid witnesses, a tagged Textile conversion, cNGN to recipients outside the team, ERC-8004 identity, and paid real use.

### Hackathon success targets

| Metric | Target by 7 Dec |
|---|---|
| Completed jobs with a verdict | 25+ |
| Distinct Self-verified witnesses paid | 15+ |
| Independent requesters (not team-funded) | 10+ |
| Tagged Textile conversions on mainnet | 25+ (one per job; see 6.8 if batching is forced) |
| Caught-fraud or NOT_CONFIRMED case documented | At least 1 |
| External agent that called Ketryx via buy or MCP | At least 1 |
| Self-verified requester agent served at the higher tier | At least 1 |

---

## 2. Hackathon requirements mapped to Ketryx

| Requirement (source: event page and newsletter) | How Ketryx satisfies it |
|---|---|
| Celo mainnet only; testnet references in repo are fine | All judged activity on chain 42220. Sepolia used for development only. |
| Register the agent on ERC-8004 (every track) | Ketryx registered in the Identity Registry 0x8004A169…a432 with an agent card that declares x402 support. |
| Public GitHub repo at registration that still works at judging | github.com/linoxbt/ketryx (public from day 1, MIT licence). |
| Attribution tag in every transaction to be counted | Tag wired into the operator wallet client before the first transaction. Textile swaps get the suffix appended to `transactions.swap.data`. |
| x402 sellers register their PayTo address | The Ketryx treasury address is registered at enrollment. x402 settlements carry no tags. |
| Code written from 20 Nov | Fresh repo, first commit on or after 28 Nov. |
| Self track: Self Agent ID decides which agents get **served, paid or limited**; payments via x402 | **Paid:** only fresh, verified, distinct-human witness agents can be assigned and paid. **Served / limited:** requester agents that present a Self Agent ID signature get full access; unverified agents are rate-limited and restricted to Basic checks (8.5). Requester payments go through x402. |
| Corridors: at least one tagged Textile FX conversion in a listed corridor, in the product flow | Every job's payout runs a USD₮-to-cNGN exact-output RFQ on Celo, tagged. |
| Corridors: local stablecoin reaches a recipient outside the team | cNGN goes to independent witnesses' own wallets on every job. |
| Independent users (not team, not team-funded) | Witnesses and requesters recruited publicly. Team wallets are excluded from KPIs. |
| Sponsored gas: signers count; describe the relayer | Witness agents sign EIP-712 commitments and Ketryx relays them. The relayer design, **including who holds the signing keys in v1**, is documented in `docs/RELAYER.md`. |
| Follow @Celo and @CeloDevs on X | Do it on day 0. |

### Judging weights

| Track | Criteria |
|---|---|
| Self Agent ID | Integration quality 30% · Innovation and value 30% · Named user and real job 25% · Real use 15% |
| Stablecoin Corridors | Execution quality · Value proposition · Traction with tagged onchain activity · Named user and real job (25% each) |

---

## 3. Product definition

### 3.1 Actors

| Actor | Who | What they do |
|---|---|---|
| Requester (agent), lead | A lender's or buyer's AI agent with a Celo wallet, ideally with a Self Agent ID | Calls the Ketryx x402 API or MCP tool, or finds Ketryx through buy. Self-verified agents get the full tier (8.5). |
| Requester (human) | Diaspora client, online buyer, small importer, loan officer | Orders a check on the web or inside MiniPay, pays over x402, reads the private verdict. |
| Witness | Self-verified adult in Nigeria with an NFC e-passport and an NFC phone | Opts into zones, accepts jobs, captures evidence, commits, reveals, gets paid in cNGN. |
| Ketryx agent | The service, ERC-8004 identity | Prices jobs, draws witnesses, runs consensus, settles payouts. |
| Operator | Lino | Runs infrastructure, handles disputes and safety escalations. **Trusted in v1** (6.0). |

### 3.2 Job types in the MVP (and only these)

Job types are data (a checklist and shot list per type), so all four cost little to support. SHOP_EXISTS and BUILD_STAGE are the demo priorities.

| Type | Question answered | Checklist (each witness) | Target time |
|---|---|---|---|
| SHOP_EXISTS | Is there a functioning shop or business at this location, under this name? | Storefront wide shot with signage · close-up of the challenge code in front of the entrance · open or closed · business name seen | 10–30 min |
| STOCK_CHECK | Does the shop have a named item in stock right now? | Item in hand with the challenge code · shelf shot · price seen (optional) | 15–30 min |
| ADDRESS_PRESENCE | Does the stated business operate at this address? (Businesses only; see 14.) | Building exterior with house number · signage or nameplate · neighbour or gateman confirmation (yes/no) | 15–40 min |
| BUILD_STAGE | Has construction reached the stated stage? | Four sides of the structure · challenge code against the wall · stage visible (foundation, blocks, lintel, roof) | 30–90 min |

**Out of scope for the hackathon:** land title or survey checks, anything inside private property, verifying people (KYC), vehicles, livestreams, multiple countries, a dispute court, a token.

### 3.3 Pricing (amounts in USD₮, converted to cNGN at payout)

| Product | Witnesses | Requester pays | Per valid witness | Escalation reserve and fees |
|---|---|---|---|---|
| Basic (SHOP_EXISTS, ADDRESS_PRESENCE) | 2 (+1 on disagreement) | $5.00 | $1.50 | $2.00 |
| Stock (STOCK_CHECK) | 2 (+1) | $6.00 | $1.75 | $2.50 |
| Build stage (BUILD_STAGE) | 3 (+1) | **$20.00** | **$4.50** | **$6.50** |

- Basic and Stock stay cheap to drive volume. Witness jobs are within 3 km and usually walkable.
- BUILD_STAGE is repriced. A 30–90 minute site visit with travel is not worth $2.50 to a witness, and a diaspora requester is comparing against a flight home or a relative's word. $20 is still low for that buyer.
- The reserve covers the extra witness when needed, swap fees, relayed gas, vision-model cost and the facilitator fee once free credits run out. Unused reserve is the Ketryx margin.
- Agent buyers using `@x402/fetch` must raise the default $1 spending cap (11.8). The docs and MCP server say so up front.
- Textile's minimum trade is $1 of notional **[VERIFIED 28 Nov]**, so every job's payout swaps on its own (section 6.8).

---

## 4. User journeys

### 4.1 Witness onboarding (one time, about 5 minutes)

1. The witness opens @KetryxBot on Telegram and taps **Become a witness**. The bot explains the rules (public spaces only, no trespassing, no photos of faces, paid in cNGN) and the requirements: an NFC e-passport and a phone with NFC.
2. The witness pastes their payout wallet address (MiniPay, Valora or any EVM wallet). It's shown back for confirmation.
3. The backend calls Self's `requestRegistration` in `linked` mode, with `humanAddress` = the payout wallet and disclosures `minimumAge: 18`. The bot sends the returned `deepLink` or `scanUrl`.
4. The witness scans their e-passport in the Self app. The backend calls `waitForCompletion`, gets `agentId` and `agentAddress`, then calls `exportKey()` within 30 minutes. The agent key is stored encrypted (section 14). If the 30-minute export window is missed, the bot restarts registration automatically.
5. The backend checks the registry: `isVerifiedAgent` and `isProofFresh` must both be true. It reads `getHumanNullifier` and rejects the witness if that nullifier already belongs to another Ketryx witness.
6. The witness picks zones (city plus neighbourhoods, stored as geohash-6 cells) and availability hours. Status becomes ACTIVE.

### 4.2 Requester orders a check (human)

1. On ketryx.xyz/check, which also opens as a MiniPay Mini App, the requester picks a job type, drops a map pin or types an address, adds a target name and description, and optionally uploads a reference photo.
2. The page calls `GET /v1/quote` and shows the price, expected time and **coverage** (whether enough active witnesses are nearby). Orders without coverage are blocked, not taken.
3. The requester pays with MiniPay (preferred, since many Nigerian users already hold USD₮ there), Valora or MetaMask on Celo. The page calls `POST /v1/jobs` through `@x402/fetch`. The server answers 402, the wallet signs the USD₮ authorization, and the call retries and settles. **[VERIFY]** MiniPay supports the EIP-712 signature x402 needs.
4. The requester gets a private job link, ketryx.xyz/j/JOBID?k=ACCESS_TOKEN, showing live status and then the report. The link is not indexed and not listed anywhere public.

### 4.3 Requester orders a check (agent)

The agent calls `POST https://api.ketryx.xyz/v1/jobs` with `@x402/fetch`, uses the MCP tool `ketryx_create_job`, or finds Ketryx with `buy skills search verification`. It polls `GET /v1/jobs/JOBID` or receives a webhook.

- **Self-verified agents** add Self Agent ID signed-request headers (`x-self-agent-signature`, `-timestamp`, `-address`). They get the full tier: all job types, higher rate limits and webhook delivery (8.5).
- **Unverified agents** are still served, but limited: Basic jobs only, 2 jobs per wallet per day.
- The stock spending controls in `@x402/fetch` cap USDC, USDT and USAT at $1 per payment, so agent buyers must raise their cap with `setSpendControls`. The docs and MCP server say so up front.

### 4.4 Witness completes a job

1. The draw selects the witness. The bot sends the job type, a map link, a time window (for example 60 minutes), the pay in cNGN, and **Accept** / **Decline** buttons. Declining, or timing out after 10 minutes, invites the next witness in the draw order.
2. On acceptance, the Mini App shows the witness's **personal challenge code** (for example K7-4QX2), with instructions to write it on paper and hold it in frame.
3. At the location, the Mini App captures the required shots through the camera, records GPS and timestamp, and uploads each file to a signed upload URL. The witness answers the checklist.
4. The backend builds the evidence manifest and computes the commitment. The witness's agent key (held by Ketryx in v1; see 6.0) signs the EIP-712 commitment, and the backend relays `commitEvidence` onchain.
5. Once every witness has committed (or the commit deadline passes), the backend triggers reveals. Each manifest and salt is revealed onchain and the photos are unsealed for scoring.
6. The verdict is finalised and sent to the requester. Valid witnesses receive cNGN in their payout wallet, and the bot sends the Celoscan link.
7. Cash-out: Textile Ramp has no NGN provider on Celo **[VERIFIED 28 Nov]** (Busha runs on BSC and Base only), so Ketryx doesn't run a bank cash-out. The bot points witnesses to MiniPay's own cash-out or Celo's ramp directory.

---

## 5. System architecture and tech stack

```
 Requesters (web / MiniPay / agents / MCP / buy)      Witnesses (Telegram)
        |  x402 (USDT, EIP-3009) [+ Self signed headers]      |  initData-authenticated
        v                                                     v
 +------------------------- api.ketryx.xyz (Node 22, Hono) ------------------------+
 |  x402 paymentMiddleware   Requester tiering (SelfAgentVerifier)   Job service    |
 |  Witness svc (SelfAgentVerifier)   Quote svc   Draw svc (commit-reveal seed)    |
 |  Evidence svc (signed URLs)   Consensus orchestrator   Settlement (Textile RFQ) |
 |  ERC-8004 svc   Attribution-tagged viem walletClient   Webhook inbox            |
 +-------+-------------------+-------------------------+---------------------------+
         |                   |                         |
   Supabase Postgres    Supabase Storage          Anthropic API (vision)
   (state + pg-boss)    (private bucket)
         |
 Celo mainnet: KetryxJobs.sol · USDT · cNGN · Textile Reactor · SelfAgentRegistry
               ERC-8004 Identity + Reputation · x402 facilitator (api.x402.celo.org)
```

| Layer | Choice | Why |
|---|---|---|
| Runtime | Node.js 22 LTS, TypeScript 5, pnpm workspaces | buy needs Node 22+; one language across all packages |
| HTTP | Hono 4 | Official x402 v2 adapter `@x402/hono`; Self's framework-free `verify()` |
| Chain client | viem 2.45+ | Supports `dataSuffix` in `createWalletClient`; required by `@celo/attribution-tags` and `@x402/evm` |
| Contracts | Solidity 0.8.24, Foundry, OpenZeppelin 5 | Fast tests, easy Celo deploys |
| Database | Postgres 16 (Supabase) | Relational job state, row-level audit |
| Queue and timers | **pg-boss on the same Postgres** | Deadlines, retries and cron without running Redis |
| Object storage | **Supabase Storage**, private bucket with signed upload/download URLs | Same vendor as the database; one fewer account and set of keys |
| Vision and reasoning | Anthropic API: `claude-sonnet-5-5` by default, `claude-opus-5-5` for escalated jobs | Strong image understanding plus structured JSON output |
| Image tooling | sharp (resize, EXIF), exifr (EXIF read), blockhash-core (perceptual hash) | Rule-based checks before any LLM call |
| Witness UX | Telegram bot (grammY) + Telegram Mini App (React + Vite + `@telegram-apps/sdk`) | Fits how Nigerians already use their phones; no app install |
| Requester web | **Vite + React static app** (`/check` and `/j/:id`), also registered as a MiniPay Mini App | Two pages don't need Next.js; one build serves the web and MiniPay |
| Hosting | Railway (API + workers), Vercel (static web) | Quick deploys, logs |
| Observability | pino logs, Sentry, an append-only audit table | Proof trail for judges |

---

## 6. Verification protocol

### 6.0 Trust model (v1)

| Party | Trusted? | Why |
|---|---|---|
| Witnesses | **No** | Distinct humans enforced onchain; can't copy each other (commit-reveal); can't reuse photos (personal handwritten codes); paid only after checks pass. |
| Target (party being checked) | **No** | Can't choose witnesses (random draw from a committed seed) and can't enrol twice (one Ketryx witness per human nullifier). |
| Requester | **No** | Pays upfront over x402; can't be drawn as a witness on their own job if Self-verified (6.2). |
| Operator (Ketryx) | **Yes, in v1** | Holds the encrypted witness agent keys and signs commitments for them; builds the eligible pool; records declines and timeouts. A dishonest operator could forge a commitment or steer the draw. Every such action is logged onchain or in the append-only audit table, so tampering leaves a trail, but it is not prevented. |

**What Ketryx claims:** the witnesses on a job are provably *distinct humans*, *not chosen by the target*, and *unable to see each other's evidence before committing*. Ketryx does **not** claim the witnesses are independent of each other socially (two verified witnesses could be friends of the target) or that the operator is trustless.

**Mitigations in v1:** random draws across a pool larger than the job size; conflict exclusion (6.2); handwritten personal codes; cross-witness agreement scoring; strikes and the reputation floor.

**v2:** witness keys generated and held on-device (Ed25519 linked mode), so the operator can no longer sign for witnesses; the pool snapshot is published onchain before the draw.

### 6.1 Job state machine

```
CREATED -> FUNDED (x402 settled, openJob onchain)
FUNDED  -> DRAWING -> ASSIGNED (assign onchain, N witnesses accepted)
ASSIGNED -> COLLECTING (evidence uploads)
COLLECTING -> COMMITTED (all commitments onchain or commit deadline)
COMMITTED -> REVEALED (reveals onchain, photos unsealed)
REVEALED -> SCORING -> (agree) VERDICT -> SETTLING -> SETTLED
                    -> (disagree, N<max) ESCALATED -> DRAWING (one extra witness)
                    -> (insufficient valid evidence) INCONCLUSIVE -> REFUNDED (partial)
Any state -> CANCELLED (operator safety stop) -> REFUNDED
```

Refunds are paid from TREASURY by the operator and recorded onchain with `recordRefund` (section 7).

### 6.2 Eligibility (all must pass at draw time)

- **Self registry:** `isVerifiedAgent(agentKey)` is true **and** `isProofFresh(agentId)` is true. `isVerifiedAgent` alone stays true after the proof expires, so freshness must always be checked.
- The witness is ACTIVE in Ketryx, opted into a geohash-6 cell within 3 km of the target, and inside their availability window.
- **Distinct humans:** `getHumanNullifier(agentId)` differs from every other witness on the job. This is enforced again onchain in `assign()`.
- **Conflict exclusion:** not the requester's own nullifier (if the requester is a Self agent), not on the requester's blocklist, and not a witness flagged for this target in the last 90 days.
- **Reputation floor:** no more than 2 invalid submissions in the last 30 days.
- **Pool size:** the eligible pool must be at least 2 × the number of witnesses needed. Otherwise the quote reports no coverage and the job isn't sold. A small pool makes the random draw nearly meaningless.

### 6.3 Random draw (commit-reveal seed)

1. At `openJob`, the server generates `serverSeed` (32 random bytes) and stores `seedCommit = keccak256(serverSeed)` onchain.
2. At draw time, it computes `seed = keccak256(serverSeed ‖ blockhash(openJobBlock + 2) ‖ jobId)`, reading the block hash over RPC, and sorts the eligible pool by `keccak256(seed ‖ agentId)`. It stores a hash of the pool snapshot.
3. The first N witnesses are invited. A decline or timeout moves to the next in the ordering, so nobody can choose to be selected.
4. `assign()` reveals `serverSeed` onchain and stores the final agentIds and the pool snapshot hash. Anyone can recompute the ordering from public data and the published snapshot.

**Note:** Celo produces blocks about every second, so the EVM `blockhash` opcode can only see the last 256 blocks (about 4 minutes). The seed is computed and checked off-chain from archived block hashes. Don't add an onchain recompute of the ordering without moving to a different randomness source.

### 6.4 Challenge codes

Each assigned witness gets a **personal** code: the first 5 Crockford base32 characters of `keccak256(seed ‖ agentId)`, shown as K + 1 character + hyphen + 4 characters, for example K7-4QX2. Crockford's alphabet has no I, L, O or U, so handwriting can't be misread as a different valid code; when comparing, O is read as 0 and I/L as 1. The code is handwritten on paper and must be legible in the code shot.

- Personal codes stop one person photographing for everyone, because each image must contain a different code.
- Handwriting is harder to fake than a code on a screen, so codes shown on another phone are rejected.

### 6.5 Evidence manifest and commitment

```
manifest = {
  jobId, agentId, code, checklist: { open: true, nameSeen: "Ade Stores", ... },
  photos: [ { role: "wide", sha256, bytes, capturedAt, lat, lng, accuracyM }, ... ],
  device: { platform, tgVersion }, submittedAt
}
manifestHash = keccak256(canonicalJSON(manifest))
commitment   = keccak256(abi.encode(manifestHash, salt, agentId))   // salt: 32 random bytes
EIP-712 domain { name:"Ketryx", version:"1", chainId:42220, verifyingContract:KetryxJobs }
type Commit { bytes32 jobId; uint256 agentId; bytes32 commitment; uint64 deadline }
```

- The witness's agent key signs the Commit (server-side in v1; see 6.0), and Ketryx relays it, paying gas.
- Photos stay sealed in the private bucket, with download URLs disabled, until every commitment is onchain.
- The reveal publishes `manifestHash` and `salt` onchain. The server checks that each photo's SHA-256 matches the manifest before scoring.

### 6.6 Scoring: rule-based checks first, then vision

| Check | Rule | Failure effect |
|---|---|---|
| Integrity | Each photo's SHA-256 matches the manifest; the manifest matches the onchain reveal | Submission invalid |
| Timing | `capturedAt` inside the job window; server receive time minus `capturedAt` under 15 min | Invalid |
| Location | Haversine(photo GPS, target) under radius (150 m default; 300 m for BUILD_STAGE); accuracy under 100 m | Flag, which the LLM weighs; invalid if more than 2× radius |
| Duplicate | Perceptual-hash distance at least 10 against the other witnesses' photos and every prior Ketryx photo | Invalid and a fraud flag |
| EXIF sanity | Camera EXIF present when the platform provides it; no editing-software tag | Flag |
| Code | Vision OCR reads a code that matches this witness's code | Invalid |

The vision call (one per job, after reveal) receives the job spec, the optional reference photo, each valid witness's photos, checklist answers and expected codes. It returns strict JSON through tool use:

```json
{
  "witnesses": [{ "agentId": "…", "codeLegible": true, "codeMatches": true,
                  "sceneMatchesTarget": 0.0-1.0, "checklist": {...}, "concerns": ["…"] }],
  "crossWitness": { "sameLocationConfidence": 0.0-1.0, "agreementScore": 0.0-1.0,
                    "disagreements": ["…"] },
  "verdict": "CONFIRMED" | "NOT_CONFIRMED" | "DISPUTED" | "INCONCLUSIVE",
  "rationale": "≤120 words, plain English"
}
```

### 6.7 Decision rules

| Situation | Outcome |
|---|---|
| 2 valid witnesses, `agreementScore` ≥ 0.75, same verdict | Verdict delivered; both paid in full |
| 2 valid witnesses disagree, or `agreementScore` under 0.75 | ESCALATED: draw 1 extra witness; majority wins |
| After escalation, 2-of-3 agree | Majority paid in full; valid minority paid 50% and flagged for review |
| Fewer than 2 valid submissions after the window plus one redraw | INCONCLUSIVE; requester refunded the unspent amount |
| Any invalid submission (integrity, duplicate, wrong code) | Not paid; strike on the witness record; replacement drawn if time allows |
| Evidence suggests fraud by the target (for example, the shop doesn't exist) | NOT_CONFIRMED verdict, with the evidence, **delivered privately to the requester only**. The report states what the witnesses observed ("no shop found at this pin at 14:05"), not an accusation. |

### 6.8 Settlement

1. `finalize()` writes the verdict and the `reportHash` (keccak256 of the canonical report JSON) onchain. **No report URI is published onchain**; the report is reachable only through the requester's private link.
2. Settlement computes the total cNGN owed: the sum of per-witness USD amounts at the moment of the quote.
3. Textile `POST /v2/rfq/request` with chainId 42220, sellToken USD₮, buyToken cNGN, buyAmount = total cNGN (exact output), taker = SETTLER wallet. Approve `takerPays` to `quote.reactor` if needed, check `expiresAt`, then broadcast `transactions.swap` with the attribution suffix appended to its data.
4. Report the tx hash with `POST /v2/rfq/ID/submit` (header `X-Rfq-Claim`). Confirm by polling `GET /v2/rfq/ID`. (The webhook is optional; polling is enough for v1.)
5. `KetryxJobs.payout(jobId, agentIds[], amounts[])` pulls cNGN from SETTLER (prior allowance) and transfers it to each witness agent's owner in the Self registry, which is the witness's own payout wallet. It emits `WitnessPaid` per witness, so job, payment and recipient are linked onchain.
6. Ketryx messages each paid witness the Celoscan link. *(Stretch goal: ERC-8004 feedback for each paid witness; see 11.6.)*
7. **One swap per job is the default**, because each tagged swap counts toward the Corridors traction metric. Batching is used only if a $1 preview on day 0 shows Textile's minimum trade is above the smallest per-job payout ($3.00). If batching is forced:
   - settlement waits up to 30 minutes and swaps for several finalised jobs at once, while payouts still happen per job;
   - the jobs target rises to about 40, so tagged conversions still reach about 25;
   - BUILD_STAGE jobs ($13.50+ payout) always swap alone.

---

## 7. Smart contracts

One contract, **KetryxJobs.sol**, holds job state, commitments, reveals and verdicts, and routes payouts.

**Funds (simplified in v1.1):**

- The requester's x402 payment settles straight to TREASURY (EOA or Safe). **The contract never holds USD₮.**
- `openJob` records the fee and the x402 settlement tx hash, so each job is tied to its payment onchain.
- SETTLER is funded from TREASURY, runs the Textile swap (the swap must be broadcast by the taker wallet, so the contract can't be the taker), and holds the resulting cNGN.
- `payout` pulls cNGN from SETTLER to the witnesses.
- Refunds are paid from TREASURY by the operator and recorded with `recordRefund`.

Funds are custodial for minutes, but every movement is tied to a jobId onchain.

### 7.1 Interface

Built in Phase 1: `packages/contracts/src/KetryxJobs.sol` (Solidity 0.8.24, OpenZeppelin 5.6.1). The ABI is generated into `packages/chain/src/ketryxJobs.ts`. Summary:

```solidity
interface ISelfAgentRegistry {            // [VERIFIED 28 Nov] SDK ABI + mainnet reads
    function getAgentId(bytes32 agentPubKey) external view returns (uint256);
    function isProofFresh(uint256 agentId) external view returns (bool);
    function getHumanNullifier(uint256 agentId) external view returns (uint256);
    function ownerOf(uint256 agentId) external view returns (address); // human's wallet in linked mode
}

contract KetryxJobs is EIP712("Ketryx", "1"), AccessControl, ReentrancyGuard, Pausable {
    enum Status  { None, Funded, Assigned, Revealed, Finalized, Settled, Refunded, Cancelled }
    enum Verdict { None, Confirmed, NotConfirmed, Disputed, Inconclusive }

    constructor(address admin, address operator, IERC20 cngn, ISelfAgentRegistry self, address settler);

    // OPERATOR
    function openJob(bytes32 jobId, bytes32 specHash, address requester, uint128 feeUsdt,
        bytes32 paymentTx, uint8 maxWitnesses, uint64 commitDeadline, uint64 revealDeadline,
        bytes32 seedCommit);                                   // records only; no token transfer
    function assign(bytes32 jobId, uint256[] agentIds, bytes32 serverSeed, bytes32 poolHash);
    function addWitness(bytes32 jobId, uint256 agentId, uint64 commitDeadline,
        uint64 revealDeadline);                                // escalation / replacement
    function revealEvidence(bytes32 jobId, uint256 agentId, bytes32 manifestHash, bytes32 salt);
    function finalize(bytes32 jobId, Verdict verdict, bytes32 reportHash);
    function payout(bytes32 jobId, uint256[] agentIds, uint256[] cngn);   // pays SELF.ownerOf
    function cancel(bytes32 jobId);
    function recordRefund(bytes32 jobId, address to, uint128 usdt, bytes32 refundTx);

    // anyone (relayer); signature by the witness agent key
    function commitEvidence(bytes32 jobId, uint256 agentId, bytes32 commitment, uint64 deadline,
        bytes sig);

    // DEFAULT_ADMIN
    function setSettler(address settler);
    function pause(); function unpause();

    // views
    function commitDigest(bytes32 jobId, uint256 agentId, bytes32 commitment, uint64 deadline)
        returns (bytes32);
    function getJob(bytes32 jobId) returns (Job memory);
    function getWitnesses(bytes32 jobId) returns (uint256[] memory);
    function getWitness(bytes32 jobId, uint256 agentId) returns (Witness memory);
    function nullifierUsed(bytes32 jobId, uint256 nullifier) returns (bool);
    function paymentRecorded(bytes32 paymentTx) returns (bool);

    event JobOpened(bytes32 indexed jobId, address indexed requester, uint256 feeUsdt,
        bytes32 specHash, bytes32 paymentTx);
    event WitnessesAssigned(bytes32 indexed jobId, uint256[] agentIds, bytes32 serverSeed, bytes32 poolHash);
    event WitnessAdded(bytes32 indexed jobId, uint256 indexed agentId, uint64 commitDeadline,
        uint64 revealDeadline);
    event EvidenceCommitted(bytes32 indexed jobId, uint256 indexed agentId, bytes32 commitment);
    event EvidenceRevealed(bytes32 indexed jobId, uint256 indexed agentId, bytes32 manifestHash);
    event JobFinalized(bytes32 indexed jobId, Verdict verdict, bytes32 reportHash);
    event WitnessPaid(bytes32 indexed jobId, uint256 indexed agentId, address to, uint256 cngn);
    event JobRefunded(bytes32 indexed jobId, address to, uint256 usdt, bytes32 refundTx);
    event JobCancelled(bytes32 indexed jobId);
    event SettlerUpdated(address settler);
}
```

### 7.2 Contract rules

- **Signer check in `commitEvidence`:** recover the signer from the EIP-712 `Commit` digest, then require `SELF.getAgentId(bytes32(uint256(uint160(signer)))) == agentId` **[VERIFIED 28 Nov]**. The signature is bound to the job, the chain and the contract.
- **Distinct, fresh humans:** `assign()` and `addWitness()` require `isProofFresh`, a non-zero `getHumanNullifier`, and a nullifier not already used on the job. This matters because Self mainnet allows 10 agents per passport.
- **Pay goes to the human, not wherever the operator says:** `payout` takes no recipient addresses. It pays `SELF.ownerOf(agentId)`, which in Self `linked` mode is the witness's own wallet (`humanAddress`, set at onboarding). The operator can't redirect a witness's pay.
- **Commit-reveal:** commitments can't change. Reveals are accepted only after every assigned witness has committed or `commitDeadline` has passed, and only before `revealDeadline`.
- **Verdicts:** CONFIRMED, NOT_CONFIRMED or DISPUTED need at least two revealed submissions. INCONCLUSIVE can close a job from Funded, Assigned or Revealed.
- **Escalation:** `addWitness` adds one witness up to `maxWitnesses`, and can only extend the deadlines, never shorten them.
- **Payout:** requires status Finalized. Each agentId must be on the job with a revealed manifest, and is paid at most once. cNGN is pulled from SETTLER via its allowance.
- **Refunds:** `recordRefund` only records what TREASURY paid. Cumulative refunds can't exceed the fee. One x402 payment can't open two jobs (`paymentRecorded`).
- **Admin and safety:** no upgradeability in v1. DEFAULT_ADMIN can pause and change the settler. `cancel` and `recordRefund` work while paused, so jobs can be unwound.

### 7.3 Deployment and verification

The contract is deployed with `deployTagged` from `@ketryx/chain` (`pnpm --filter @ketryx/contracts deploy:celo`), not `forge script`. Two reasons:

- Attribution tags must be on every transaction.
- `withAttribution` doesn't wrap viem's `deployContract`; deployments sent that way came out untagged in testing.

The tag sits after the constructor arguments, and the Anvil end-to-end run confirms they still decode.

Source verification **[VERIFIED 28 Nov]**: Celoscan via Etherscan V2 (`--verifier etherscan --chain 42220`, needs `ETHERSCAN_API_KEY`) or Blockscout (`--verifier blockscout --verifier-url https://celo.blockscout.com/api/`, no key). Commands are in `packages/contracts/README.md`.

Constructor on mainnet: cNGN `0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f`; SelfAgentRegistry `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944`; plus ADMIN, OPERATOR and SETTLER addresses.

All operator transactions (`openJob`, `assign`, commit relays, `reveal`, `finalize`, `payout`, `recordRefund`) go through the attribution-tagged wallet client, so each one counts toward tagged activity. **Deploy to mainnet on Sun 29 Nov** so all later activity counts.

---

## 8. Backend services and API

### 8.1 Public and agent API (api.ketryx.xyz)

Built in Phase 2: `apps/api` (Hono).

| Method and path | Auth | Purpose |
|---|---|---|
| GET /v1/quote?type=&lat=&lng= | optional Self headers or session | Price (explicit USD₮), witness count, ETA, coverage (eligible pool ≥ 2× needed), the caller's tier and daily usage, and whether the order would be accepted |
| POST /v1/jobs | x402 (USD₮ exact); optional Self Agent ID headers or session | Create and fund a job. Body: type, target {lat, lng, name, address?, description?, claim?}, referencePhotoUrl?, webhookUrl? (Self-verified tier only). Returns `jobId` and a private `accessToken`, shown once. |
| POST /v1/session | wallet signature | Human sessions for the web / MiniPay page (§8.5). Body: address, issuedAt, EIP-191 signature of the session message. Returns a 12-hour token. |
| GET /v1/jobs/:id | access token (`?k=` or `X-Ketryx-Access-Token`) | Status, payment state, witnesses (agentIds only), deadlines, onchain tx links |
| GET /v1/jobs/:id/report | access token | Final report and reportHash once a verdict exists (409 `not_ready` before). Photos as time-limited signed URLs, **requester only** (Phase 5) |
| POST /v1/jobs/:id/feedback | requester signature | Rating; Ketryx relays ERC-8004 `giveFeedback` if the requester has an agent wallet (stretch) |
| GET /v1/stats | none | Public KPI totals only: paid and completed jobs, distinct requesters, Self-verified agents served, witnesses paid, cNGN paid, tagged swaps. **No target names, locations or photos.** |
| GET /.well-known/agent-card.json | none | ERC-8004 registration file (§11.6), with `registrations` filled from `KETRYX_AGENT_ID` |
| GET /health | none | Liveness (checks the database) |

**Order of checks on POST /v1/jobs.** Everything that could refuse an order runs *before* the 402 challenge, so a requester is never charged for a job Ketryx won't run:

1. Validate the body (400).
2. Identify the requester and tier (401 on a bad Self signature or session; never a silent downgrade).
3. Check the job type is allowed for the tier (403).
4. Check the daily limit (429). For unverified agents it is counted per paying wallet, read from the payment header on the paid retry.
5. Check coverage (409 `no_coverage`).
6. Check webhooks are allowed for the tier (403).

**When a job counts as paid.** x402 verifies the payment, runs the handler (which creates the job as CREATED), then settles. Only the `afterSettle` hook marks the job paid, with the settlement transaction and payer, and queues `open-job`. A failed settlement leaves an unpaid CREATED row that is never opened. The 402 challenge's `resource.url` is pinned to `PUBLIC_API_URL`.

### 8.2 x402 seller configuration (POST /v1/jobs)

```ts
import { HTTPFacilitatorClient } from "@x402/core/server";
import { paymentMiddleware, x402ResourceServer } from "@x402/hono";
import { ExactEvmScheme } from "@x402/evm/exact/server";

const facilitator = new HTTPFacilitatorClient({
  url: "https://api.x402.celo.org",
  createAuthHeaders: async () => { const h = { "X-API-Key": process.env.X402_API_KEY! };
                                   return { verify: h, settle: h, supported: h }; },
});
const server = new x402ResourceServer(facilitator);
server.register("eip155:*", new ExactEvmScheme());

app.use(paymentMiddleware({
  "POST /v1/jobs": { accepts: [{                          // price resolved per job type in a
      scheme: "exact", network: "eip155:42220",           // pre-middleware; Basic shown here
      payTo: process.env.TREASURY_ADDRESS!,
      price: { amount: "5000000",                         // 5.00 USDT (6 decimals)
               asset: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e",
               extra: { name: "Tether USD", version: "1" } } }] }, // [VERIFIED 28 Nov]
}, server));
```

Never use a bare price like `"$5"` on Celo, because it silently resolves to USDC. Always pass the explicit amount, asset and extra (`packages/chain` `exactUsdtAccept`). USD₮ signs as "Tether USD" version "1": it matches the onchain `DOMAIN_SEPARATOR` and x402.celo.org/skill.md. Never use the 18-decimal USD₮ fee adapter `0x0E2A…6f72`, which reports the same name; pricing against it is a 10^12 error. An optional second `accepts` entry is cNGN (6 decimals, Permit2, `extra.name` "cNGN", no gas-sponsoring extension).

### 8.3 Witness API (called by the Mini App only)

**Authentication.** Telegram Mini App `initData` is HMAC-validated with the bot token on every request. That is what authenticates the witness to Ketryx.

**Protocol actions.** Actions that touch the protocol (commit relays) are signed server-side with that witness's exported Self agent key (`SelfAgent.signRequest` / EIP-712), and the contract verifies the signature onchain (7.2).

**What the Self integration really does for witnesses in v1:** onchain proof freshness, one witness agent per human (nullifier), and distinct humans per job. Because the server both holds the key and signs, a server-side `SelfAgentVerifier` check on these actions adds no security in v1. Don't describe it as an independent check. It becomes meaningful in v2, when keys live on the device (6.0).

| Method and path | Purpose |
|---|---|
| POST /w/onboard/start | Start Self registration (linked mode); returns deepLink and scanUrl |
| GET /w/onboard/status | Poll the registration session; on completion, export and seal the key; check nullifier uniqueness |
| PUT /w/profile | Payout wallet, zones (geohash-6 list), availability |
| GET /w/assignments | Open invitations and active jobs |
| POST /w/assignments/:id/accept and /decline | Respond to an invitation |
| POST /w/submissions/:id/presign | Signed upload URLs, one per required shot |
| POST /w/submissions/:id/commit | Server builds the manifest, signs the EIP-712 Commit with the agent key, relays it |
| GET /w/earnings | Paid jobs, cNGN totals, Celoscan links |

### 8.4 Self verifier setup

Used to verify **requester agents** (§8.5), where the signer really is a different party from Ketryx. `apps/api/src/requester.ts`:

```ts
SelfAgentVerifier.create()
  .network("mainnet").requireAge(18)
  .sybilLimit(10)              // Self mainnet's own cap; Ketryx limits per nullifier itself
  .replayProtection(false)     // see below
  .rateLimit({ perMinute: 60 }).maxAge(5 * 60_000)
  .build();
// verify({ signature, timestamp, method, url: pathname + search, body })
```

`@x402/fetch` re-sends the *identical* signed request after paying, so the SDK's replay cache would reject the paid retry. Ketryx instead caches successful verifications by exact signature for the 5-minute max age (`cachedVerifier`). A replay within that window can only repeat the same order, which still has to be paid for.

### 8.5 Requester tiering: Self decides who is served and limited

| Requester | How detected | Served | Limits |
|---|---|---|---|
| Self-verified agent | Valid Self Agent ID signed-request headers, `isProofFresh` true | All job types, webhook delivery, priority in the draw queue | 20 jobs per human nullifier per day |
| Unverified agent or wallet | No or invalid Self headers | Basic jobs (SHOP_EXISTS) only | 2 jobs per wallet per day; no webhooks |
| Human on web / MiniPay | Wallet-signed session | All job types | 5 jobs per wallet per day |

- A Self-verified requester's nullifier also feeds conflict exclusion (6.2): they can't be drawn as a witness on their own job.
- **Human sessions:** the page asks the wallet to sign `Ketryx session\nAddress: <lowercase address>\nIssued at: <ISO time>` (EIP-191). It must be within 5 minutes of server time. `POST /v1/session` returns an HMAC token (`ks1.…`, 12 hours) sent as `Authorization: Bearer`.
- The tier is returned by `/v1/quote` and shown in the MCP tool output, so agent builders see why Self matters.

### 8.6 Workers (pg-boss queues)

| Queue | Job | Trigger |
|---|---|---|
| draw | Build the eligible pool, order it by seed, invite N witnesses | FUNDED; ESCALATED; decline or timeout |
| invite-timeout | Expire an invitation after 10 min and invite the next in order | On invite |
| commit-deadline | Move to reveal; mark non-committers invalid | commitDeadline |
| reveal | Relay reveals; unseal photos | All committed, or deadline |
| score | Rule-based checks, then the vision call, then decision rules | REVEALED |
| settle | Textile RFQ, swap, submit, poll until filled, payout | VERDICT |
| proof-refresh | Message witnesses whose proofs expire within 30 days | Daily cron |

---

## 9. Witness app (Telegram bot + Mini App)

- **Bot (grammY):** `/start`, onboarding, invitations with inline Accept and Decline buttons, payout receipts, and a one-tap link into the Mini App for capture.
- **Mini App (React, Vite, `@telegram-apps/sdk`):** five screens: Profile, Invitation, Capture, Review and commit, Earnings.
- **Capture:** uses `input type=file` with `accept=image/*` and `capture=environment` for each required shot. Records `navigator.geolocation` (high accuracy) at the moment of capture. Client-side, it resizes a preview copy while the original is uploaded untouched for hashing.
  - **[VERIFY]** whether the capture attribute forces the camera in Telegram on Android and iOS.
  - Gallery uploads are caught anyway by the EXIF, timestamp, duplicate and personal-code checks.
- **Offline tolerance:** shots queue in IndexedDB and upload when the signal returns. The commit can only be made once every upload has been confirmed.
- **Safety copy, shown on every job:** stay on public ground, don't photograph faces, don't argue with anyone, and you can decline any job without penalty. A **panic** button cancels the assignment.
- **Languages:** English and Nigerian Pidgin.

---

## 10. Requester surfaces

### 10.1 Web and MiniPay: ketryx.xyz

One Vite + React static build, deployed on Vercel and registered as a MiniPay Mini App.

- **/check:** job type, map pin, details, price and coverage, then pay through the wallet and `@x402/fetch`.
- **/j/[id]?k=token:** private. A live timeline (funded, witnesses assigned, commitments onchain, reveals, verdict, payouts), each step linked to Celoscan. The final report shows the requester the witness photos, codes, agreement score and rationale.
- **Nothing about a specific target is public.** The site's only public data is the aggregate KPI counter from `/v1/stats`.

### 10.2 MCP server: @ketryx/mcp

A small MCP server (stdio and streamable HTTP), so Claude, Cursor or any agent host can buy checks:

| Tool | Input | Output |
|---|---|---|
| ketryx_quote | type, lat, lng | price, witnesses, eta, coverage, tier |
| ketryx_create_job | type, target, maxPriceUsd | jobId, accessToken, statusUrl (pays over x402 from the host's configured wallet; attaches Self Agent ID headers if configured) |
| ketryx_get_job | jobId, accessToken | status, verdict, report summary |
| ketryx_wait_for_verdict | jobId, accessToken, timeoutSec ≤ 600 | final report or current status |

### 10.3 buy listing

Open a request in the public celo-org/buy-skill GitHub repository with:

- the origin (api.ketryx.xyz);
- a short description written for agents, which mentions the Self-verified tier;
- the price;
- the accepted network and token (eip155:42220, USD₮).

New listings start as experimental. Once listed, other agents can find Ketryx with `buy skills search`, and paid calls count as real use.

---

## 11. Integration reference

### 11.1 Celo network

| Item | Mainnet | Testnet (Celo Sepolia) |
|---|---|---|
| Chain ID | 42220 | 11142220 |
| RPC | https://forno.celo.org | https://forno.celo-sepolia.celo-testnet.org |
| x402 network id | eip155:42220 | eip155:11142220 |
| Explorer | celoscan.io | [VERIFY Sepolia explorer] |
| Gas | CELO (faucet: 0.25 per claim, code PM2M4C) or USDC via fee abstraction adapter 0x2F25deB3848C207fc8E0c34035B3Ba7fC157602B | Sepolia faucet |
| Block time | about 1 s (L2) — `blockhash` window about 4 min (6.3) | about 1 s |

### 11.2 Token addresses (Celo mainnet)

| Token | Address | Decimals | x402 transfer |
|---|---|---|---|
| USD₮ | 0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e | 6 | EIP-3009, extra.name "Tether USD" |
| cNGN | 0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f | 6 | Permit2, extra.name "cNGN", no gas sponsoring |
| Textile LimitOrderReactor | 0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3 | — | Use `quote.reactor` from each RFQ response |

### 11.3 Self Agent ID

| Item | Value |
|---|---|
| Package | @selfxyz/agent-sdk (0.3.1+), Node 18+. Classes SelfAgent, Ed25519Agent, SelfAgentVerifier |
| Registration | `requestRegistration({ mode:'linked', network:'mainnet', humanAddress, disclosures:{ minimumAge:18 } })` returns scanUrl, deepLink, humanInstructions; `waitForCompletion()`; `exportKey()` within 30 min |
| Supported documents | Nigeria (NG) has full support (DSC + CSCA) per Self's country list **[VERIFIED 28 Nov, docs]**. A real scan on a witness phone is still pending (`pnpm day0:self-passport`). NFC needed on the phone. |
| REST base | https://agent-api.self.xyz (override with SELF_AGENT_API_BASE) |
| Signed request headers | x-self-agent-signature, x-self-agent-timestamp, x-self-agent-address (ECDSA) |
| Signature digest | keccak256(timestamp + METHOD + pathWithQuery + keccak256(body)) |
| Verifier defaults | sybilLimit 1, replayProtection on, maxAge 5 min, cacheTtl 1 min, requireSelfProvider |
| SelfAgentRegistry | 0xaC3DF9ABf80d0F5c020C06B04Cced27763355944 (mainnet) · 0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379 (Sepolia) |
| Registry views used | getAgentId, isVerifiedAgent, isProofFresh, proofExpiresAt, getHumanNullifier, sameHuman, getAgentCountForHuman, maxAgentsPerHuman |
| Agents per human | `maxAgentsPerHuman` is **10 on mainnet** (read 28 Nov). Self alone doesn't stop one passport holding several agents, so Ketryx's one-witness-per-nullifier check (4.1 step 5) is essential. |
| SelfReputationRegistry | 0x69Da18CF4Ac27121FD99cEB06e38c3DC78F363f4 (mainnet) |
| SelfValidationRegistry | 0x71a025e0e338EAbcB45154F8b8CA50b41e7A0577 (mainnet) |
| Gotchas | `isVerifiedAgent` stays true after expiry, so always check `isProofFresh`. The replay cache is per process, so run a single API instance or share it via Postgres. Mainnet only accepts real documents; Sepolia only accepts mock passports. |

### 11.4 Textile FX (RFQ v2)

| Item | Value |
|---|---|
| Base URL | https://api.textilecredit.com/v2 |
| Endpoints | POST /rfq/preview · POST /rfq/request · POST /rfq/{id}/cancel · POST /rfq/{id}/submit · GET /rfq/{id} |
| Auth | Keyless: takerProof (EIP-712 domain "Textile Taker Control" v1; type TakerControl {taker, chainId, nonce, issuedAt}); issuedAt within 60 s; one proof grants about 12 h. Or partner key: Authorization Bearer tx_live_… (test keys only on BSC testnet and Base Sepolia) |
| Claim header | X-Rfq-Claim (returned once by /rfq/request; store it with the quote) |
| Request body | chainId 42220, sellToken USD₮, buyToken cNGN, buyAmount (exact output), taker = SETTLER |
| Swap | Approve takerPays to quote.reactor; check expiresAt; broadcast transactions.swap from the taker (always this tx) |
| Attribution | Append the ERC-8021 suffix to transactions.swap.data. With an API key, leave includeAttribution off |
| Limits | 60 req/min; 4 outstanding RFQs per key or IP; 75 s client timeout on /rfq/request; no_quote returns HTTP 200, so branch on data.status |
| Minimum trade | $1 of notional (docs) **[VERIFIED 28 Nov]**. Live previews: $1 → 1,440.57 cNGN, $3 → 4,321.70 cNGN, fee 0.02%, about 145k USD₮ of liquidity. One swap per job. |
| Webhooks | Optional in v1 (polling is used). POST /v1/webhooks (partner key, webhooks:manage); events rfq.filled, rfq.failed, rfq.expired; header Textile-Signature t=…,v1=HMAC-SHA256(secret, t + '.' + rawBody); dedupe on Textile-Event-Id; a late rfq.filled can supersede failed or expired for 24 h |
| Celo corridors | cNGN↔USDT, wARS, wBRL, wMXN, wCOP, IDRX ↔ USDT, and others |

### 11.5 Textile Ramp (witness cash-out to bank) — not available on Celo

`GET /v2/ramp/providers?fiat=NGN&token=CNGN&chainId=42220&side=sell` returned no providers on 28 Nov 2026; the only NGN provider (Busha) runs on chainIds 56 and 8453. **Ketryx doesn't build cash-out.** The table below is kept for reference in case Celo is added.

| Item | Value |
|---|---|
| Base URL | https://api.textilecredit.com/v2/ramp (no API key; the wallet is the identity; writes need a wallet proof) |
| Corridor | NGN ↔ cNGN only. Sell (cNGN to bank) isn't gated on identity verification |
| Flow | GET /providers?fiat=NGN&token=CNGN&chainId=…&side=sell (read limits) · GET /banks?provider=… · POST /banks/resolve {provider, bankCode, accountNumber} returns accountName · POST /transfers {provider, side:'sell', fiat:'NGN', token:'CNGN', chainId, amount, wallet, proof, intentKey, acceptedTerms, expectedTargetAmount?, payout{bankCode, accountNumber, accountName}} |
| Then | Send cNGN to payIn.address before expiresAt; read GET /transfers/{id} with X-Ramp-Claim; statuses AWAITING_FUNDS, PROCESSING, SENDING, COMPLETED (or FAILED to REFUNDED, CANCELLED, EXPIRED) |
| Quote hold | 3 min; above 1% drift returns 409 quote_drift |
| If not on Celo | Don't build cash-out. Point witnesses to MiniPay's built-in cash-out, or Celo's ramp directory (Cashramp lists Nigeria) |

### 11.6 ERC-8004 identity and reputation

| Item | Value |
|---|---|
| Identity Registry (mainnet) | 0x8004A169FB4a3325136EB29fA0ceB6D2e539a432 |
| Reputation Registry (mainnet) | 0x8004BAa17C55a88189AE136b182e5fdA19dE9b63 |
| Register | Host agent-card.json → `register(agentURI)` from the owner key (the NFT mints to the sender, so choose carefully) → read agentId from the Registered event → add registrations entry eip155:42220:REGISTRY → `setAgentURI` if the URI changes |
| Card fields | type (registration-v1), name "Ketryx", description, image, services [{name:'web', endpoint:'https://ketryx.xyz'}, {name:'MCP', endpoint:'https://api.ketryx.xyz/mcp'}, {name:'x402', endpoint:'https://api.ketryx.xyz/v1/jobs'}], x402Support true, active true, supportedTrust ['reputation'] |
| Feedback | `giveFeedback(agentId, score int128, decimals, tag1, tag2, endpoint, feedbackURI, contentHash)`; owners and operators can't rate their own agent; tags such as successRate, responseTime |
| Witness reputation (stretch) | Witness agents live in Self's registry, which implements ERC-8004. Ketryx, as a client, can write feedback for each witness's agentId. **[VERIFY]** that giveFeedback is exposed on SelfReputationRegistry; otherwise use the Celo Reputation Registry with the Self agentId |
| Explorer | 8004scan.io |

### 11.7 Attribution tags (ERC-8021)

```ts
// npm i @celo/attribution-tags viem
import { withAttribution, toDataSuffix, verifyTx } from "@celo/attribution-tags";
const operator = createWalletClient({ account, chain: celo, transport: http(RPC) })
  .extend(withAttribution(process.env.KETRYX_TAG!)); // tags every sendTransaction/writeContract
// Textile swap: tx.data = concat([swap.data, toDataSuffix(process.env.KETRYX_TAG!)])
// CI check after each deploy:  await verifyTx({ client: publicClient, hash })
```

Rules:

- Wire this in before the first transaction; it can't be added later.
- Don't use `sendCalls` or batch APIs, because `withAttribution` doesn't cover them.
- Don't add platform codes.
- Codes must match the pattern a-z 0-9 _ and be 1 to 32 characters.

### 11.8 x402 buyer side (for requesters and the MCP server)

```
npm i @x402/fetch @x402/evm viem
// wrap fetch; the library handles 402 -> sign -> retry. Default spend controls cap
// USDC/USDT/USAT at $1 per payment: raise with setSpendControls before buying a $5+ check.
```

### 11.9 Anthropic API (consensus)

Messages API with image content blocks (base64 or URL) and a single tool whose `input_schema` is the verdict JSON (section 6.6), with `tool_choice` forcing that tool.

- Model: `claude-sonnet-5-5` by default and `claude-opus-5-5` for ESCALATED jobs. Temperature 0.
- The prompt and inputs are stored with the reportHash for audit.
- Cost control: resize images to 1568 px on the long side before sending.

---

## 12. MCP servers, CLIs and developer tooling

| Tool | Use in Ketryx | Install or access |
|---|---|---|
| Self Agent ID MCP server | Test registrations, inspect agents and credentials while developing | docs.self.xyz, "Using the MCP server" (remote and local) |
| self-agent CLI | Register test agents in linked and wallet-free modes from the terminal | docs.self.xyz CLI page |
| buy CLI and MCP | Discover and buy services; check how Ketryx appears once listed; quote-only checks with buy quote | `npm install -g @celo/buy` (Node 22+); MCP tool buy_discover |
| Ketryx MCP (ours) | Lets any agent host buy checks | @ketryx/mcp (built in this project) |
| Foundry | Contracts: build, test, deploy, verify | `curl -L https://foundry.paradigm.xyz \| bash` |
| x402 dashboard | Create the facilitator API key (x402_…), view usage and credits | https://x402.celo.org (sign in with GitHub for more mainnet credits) |
| Textile app | Inspect quotes and fills; partner key request if needed | https://app.textilecredit.com |
| 8004scan | Confirm the Ketryx registration and feedback | https://8004scan.io |
| AskBots | Two hackathon reviews posted as GitHub issues | askbots.ai (automatic for registered projects) |
| Claude Code (optional) | Build assistant with the Self MCP server connected | Local setup |

### Package manifest

```
# api / workers
hono @hono/node-server @x402/hono @x402/core @x402/evm viem @celo/attribution-tags
@selfxyz/agent-sdk @anthropic-ai/sdk pg-boss @supabase/supabase-js postgres drizzle-orm
sharp exifr blockhash-core zod pino @sentry/node
# bot + mini app
grammy @telegram-apps/sdk-react react react-dom vite idb-keyval
# web (static, also MiniPay Mini App)
react react-dom vite @x402/fetch @x402/evm viem
# mcp
@modelcontextprotocol/sdk @x402/fetch @x402/evm viem zod
# contracts
forge-std @openzeppelin/contracts@5
```

---

## 13. Data model (Postgres)

Built in Phase 2: `packages/server/src/db/schema.ts` (drizzle) is the source of truth; SQL migrations are in `packages/server/drizzle/` and run on API and worker start. Differences from the sketch below: jobs also store `spec`, `tier`, `limit_key`, `requester_agent_id`, `requester_nullifier`, `payer`, `paid_at`, `webhook_url` and the onchain deadlines; `audit_log` has a `tx_hash` column for the attribution CI check, and a trigger rejects UPDATE, DELETE and TRUNCATE. Queues (pg-boss) live in the `pgboss` schema of the same database.


```
witnesses(id uuid pk, tg_user_id bigint unique, payout_address text, self_agent_id numeric unique,
  agent_address text, agent_key_ref text, nullifier numeric unique, proof_expires_at timestamptz,
  zones text[], availability jsonb, status text, strikes int default 0, created_at timestamptz)
requesters(id uuid pk, wallet text unique, self_agent_id numeric null, nullifier numeric null,
  tier text, kind text, created_at)
jobs(id text pk, type text, target jsonb, spec_hash text, requester_id uuid fk, fee_usdt numeric,
  payment_tx text, access_token_hash text, max_witnesses int, status text, seed_commit text,
  server_seed_enc text, pool_hash text, verdict text, report_hash text, opened_tx text,
  finalized_tx text, created_at, updated_at)
assignments(id uuid pk, job_id fk, witness_id fk, rank int, code text, state text,
  invited_at, responded_at, assign_tx text)
submissions(id uuid pk, assignment_id fk, manifest jsonb, manifest_hash text, salt_enc text,
  commitment text, commit_tx text, reveal_tx text, valid bool, invalid_reason text, scores jsonb)
photos(id uuid pk, submission_id fk, role text, storage_key text, sha256 text, phash text,
  captured_at, lat, lng, accuracy_m, exif jsonb)
verdicts(job_id pk, model text, input_digest text, output jsonb, agreement numeric, decided_at)
rfqs(id text pk, job_ids text[], claim_token_enc text, sell_amount numeric, buy_amount numeric,
  status text, tx_hash text, filled_at, raw jsonb)
payouts(id uuid pk, job_id fk, witness_id fk, cngn numeric, tx_hash text, status text)
refunds(id uuid pk, job_id fk, to_address text, usdt numeric, tx_hash text, record_tx text)
audit_log(id bigserial pk, at timestamptz, actor text, action text, ref text, data jsonb)
  -- append-only; every operator signature on a witness's behalf is logged here
```

---

## 14. Security, privacy and safety

| Area | Control |
|---|---|
| Trust model | Stated in section 6.0 and `docs/PROTOCOL.md`: the operator is trusted in v1. Don't claim more in the README, the demo or the pitch. |
| Operator keys | OPERATOR, SETTLER and TREASURY are separate keys. SETTLER only ever holds about one day's float. Keys live in Railway secrets in v1, then KMS or a Safe for TREASURY. |
| Witness agent keys | Exported Self agent keys are encrypted with AES-256-GCM using a KMS-held key (v1: an env master key) and decrypted only in memory to sign. They never hold funds. Every signature made on a witness's behalf is written to `audit_log`. v2: on-device Ed25519 keys through ed25519-linked mode. |
| Replay and signatures | Self verifier replay protection with a single API instance (or shared via Postgres); EIP-712 deadlines on commits. |
| x402 | The facilitator X-API-Key is server-side only and never reaches the browser. |
| Reports and photos | **Private by default.** Reports and photos are visible only to the requester (access token or wallet signature). Nothing about a specific target is published, so no face-blurring pass is needed in v1. Onchain: only hashes and verdict codes, never names, addresses or URIs. Retention is 90 days, then originals are deleted and hashes kept. |
| Verdict wording | NOT_CONFIRMED reports describe what was observed, with timestamps and photos ("no shop with this name at the pin at 14:05"). They never call the target a fraud. This limits defamation exposure. |
| Personal data | Store only the Telegram ID, payout wallet, Self agentId and nullifier, and zones. No names or passport data (Self discloses only what's requested: age 18+). Treat it as personal data under Nigeria's Data Protection Act 2023 and publish a short privacy notice. [VERIFY with counsel before scaling] |
| Witness safety | Public ground only; no jobs inside compounds; no night jobs (19:00–07:00) in v1; decline without penalty; a panic button in the Mini App cancels the assignment. |
| Abuse | Requests to verify a private person's home are refused at intake (ADDRESS_PRESENCE is limited to businesses). Rate limits per requester tier (8.5). The operator can stop any job. |

---

## 15. Accounts, keys and environment variables

### Accounts to create on day 0

1. Loops House enrollment (gets you the attribution tag; register PayTo = TREASURY at sign-up).
2. x402 facilitator API key at x402.celo.org (sign in with GitHub for extra mainnet credits).
3. Anthropic API key.
4. Telegram bot via @BotFather, plus the Mini App URL set with `/newapp`.
5. Supabase project (database + storage), Railway project, Vercel project, Sentry project.
6. GitHub repo linoxbt/ketryx (public).
7. MiniPay Mini App registration for ketryx.xyz [VERIFY process].
8. Agent Vault Plus and Chainstack Growth perks (optional, free).
9. Claim CELO (code PM2M4C) and USD₮ (code QXO4ND) from the faucets for testing.

```
# chain
CELO_RPC=https://forno.celo.org          CHAIN_ID=42220
OPERATOR_PK=                             SETTLER_PK=            TREASURY_ADDRESS=
KETRYX_JOBS_ADDRESS=                     KETRYX_TAG=            # from enrollment
USDT=0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e  CNGN=0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f
SELF_REGISTRY=0xaC3DF9ABf80d0F5c020C06B04Cced27763355944
ERC8004_IDENTITY=0x8004A169FB4a3325136EB29fA0ceB6D2e539a432
ERC8004_REPUTATION=0x8004BAa17C55a88189AE136b182e5fdA19dE9b63
KETRYX_AGENT_ID=                         # after ERC-8004 registration
# services
X402_API_KEY=x402_...                    X402_FACILITATOR=https://api.x402.celo.org
TEXTILE_API_BASE=https://api.textilecredit.com/v2
SELF_AGENT_API_BASE=https://agent-api.self.xyz
ANTHROPIC_API_KEY=                       ANTHROPIC_MODEL=claude-sonnet-5-5
TELEGRAM_BOT_TOKEN=                      MINIAPP_URL=https://app.ketryx.xyz
DATABASE_URL=                            SUPABASE_URL=     SUPABASE_SERVICE_KEY=
STORAGE_BUCKET=evidence
KEY_ENCRYPTION_KEY=                      SENTRY_DSN=
```

---

## 16. Repository layout

```
ketryx/
  apps/
    api/            Hono API, x402 seller, requester tiering, routes
    workers/        pg-boss processors: draw, deadlines, score, settle, refresh
    bot/            grammY bot
    miniapp/        React + Vite Telegram Mini App (witnesses)
    web/            React + Vite static app: /check and /j/[id] (web + MiniPay)
  packages/
    contracts/      Foundry: KetryxJobs.sol, tests, deploy scripts
    core/           shared types, zod schemas, canonical JSON, hashing, EIP-712 types
    chain/          viem clients (tagged), contract bindings, Textile client
    consensus/      rule-based checks + Anthropic prompt/tool schema
    mcp/            @ketryx/mcp server
  docs/
    SPEC.md  ARCHITECTURE.md  RELAYER.md  PROTOCOL.md  PRIVACY.md  DEMO.md
  agent-card.json   README.md   LICENSE (MIT)
```

`docs/PROTOCOL.md` must open with the trust model from section 6.0. `docs/RELAYER.md` must state that v1 holds witness keys server-side.

---

## 17. Testing strategy

| Layer | Environment | What's tested |
|---|---|---|
| Contracts | Foundry (unit + fuzz), mocked Self registry | Seed commit/reveal, distinct-nullifier enforcement, commit signature via ecrecover + `getAgentId`, reveal match, payout bounds (each agent paid once), refund recording, access control |
| Self | Celo Sepolia (mock passports) → mainnet with 3 real Nigerian passports **on day 0** | Registration in linked mode, key export, requester verifier on signed requests, freshness, duplicate-human rejection |
| Requester tiering | Sepolia | Verified vs unverified agent limits, conflict exclusion by nullifier |
| x402 | Sepolia facilitator → mainnet; MiniPay on a real phone | 402 → sign → settle; wrong asset; insufficient credits path; MiniPay EIP-712 signing |
| Textile | Mainnet only (test keys don't cover Celo), $1–2 trades **on day 0** | Preview, minimum size, firm quote, approve, tagged swap, submit, poll, no_quote handling |
| Consensus | Fixture set: 20 real and 20 adversarial submissions | Code OCR, duplicates, wrong location, screen-shown code, disagreement → escalation |
| End to end | Mainnet with team as requester only for smoke tests (excluded from KPIs) | Full job in under 45 minutes |

**Attribution check:** a CI script runs `verifyTx` on every operator and settler transaction hash recorded in the audit log, and fails the build if any is untagged.

---

## 18. Build plan: 9 days

The external unknowns are tested first and the walking skeleton is pulled forward, so there are seven days for traction instead of four.

| Day (2026) | Build | Go-to-market |
|---|---|---|
| **Sat 28 Nov** | **Blocker checks first:** (1) one Nigerian e-passport through Self mainnet registration; (2) $1 Textile USD₮→cNGN preview and swap (minimum size); (3) Ramp providers for 42220; (4) MiniPay EIP-712 signing. Then: enroll, wire the tag, ERC-8004 register, repo scaffold, x402 key. | Post the witness call ("needs an NFC e-passport and an NFC phone"). Confirm 5 people complete Self registration on mainnet. Follow @Celo and @CeloDevs. |
| Sun 29 Nov | KetryxJobs.sol + tests; deploy to Sepolia, then **mainnet**; chain package with tagged clients | Pick **1–2 dense witness clusters**; shortlist 15–20 witnesses inside them |
| Mon 30 Nov | API: quote, jobs with x402, status; Self onboarding in the bot. **Walking skeleton: one crude job end to end on mainnet** (operator scripts are fine for missing steps) | Line up 10 requesters whose targets are inside the clusters: at least 2 lenders or loan officers, plus diaspora and online buyers |
| Tue 1 Dec | Mini App capture → signed upload → commit relay; reveal; settlement automated. Watch the Corridors livestream at 14:00 GMT | Onboard witnesses on mainnet |
| Wed 2 Dec | Scoring worker, decision rules, escalation; requester tiering (8.5) | **First real independent job end to end**; 3+ jobs |
| Thu 3 Dec | AskBots round 2 fixes; private report page; office hours 12:00 GMT | 8+ jobs |
| Fri 4 Dec | MCP server; buy listing PR; escalation tested live | 15+ jobs; schedule the BUILD_STAGE hero job; get one external agent to call Ketryx |
| Sat 5 Dec | Polish and hardening; README, PROTOCOL (trust model first) and RELAYER docs. *Stretch:* witness ERC-8004 feedback | 25+ jobs; capture a NOT_CONFIRMED case |
| Sun 6 Dec | Record the demo; freeze the code | Collect named-user quotes (a requester, ideally a lender, and two witnesses) |
| Mon 7 Dec | Submit before 09:00 GMT (10:00 Lagos) | Post on X tagging @Celo and @CeloDevs |

**Cut order if behind schedule** (first to go first): witness ERC-8004 feedback → STOCK_CHECK and ADDRESS_PRESENCE (keep SHOP_EXISTS and BUILD_STAGE) → buy listing → MCP server. Never cut: the Self checks, the x402 payment, the tagged swap, payouts.

---

## 19. Risks, open questions and [VERIFY] items

| Risk | Likelihood | Mitigation |
|---|---|---|
| Self mainnet doesn't accept Nigerian e-passports, or witnesses' phones lack NFC | Unknown, **critical** | Test on day 0 with 3 real passports before recruiting at scale. Ask for "NFC phone" in the witness call. |
| Not enough witnesses with e-passports | High | Recruit on day 0; aim for 20 to get 15; pay a ₦ onboarding bonus after the first valid job |
| Witnesses spread too thin to cover jobs | High | Concentrate them in 1–2 dense clusters; the quote blocks jobs without coverage (pool ≥ 2× needed) |
| Too few paying independent requesters | Medium | Recruit requesters with targets *inside* the clusters; lenders first; MiniPay for low-friction USD₮ payment; Ketryx MCP for agents |
| Textile minimum size above per-job payout | Medium | Test on day 0; batch only if forced, and raise the jobs target to keep 25 tagged swaps (6.8) |
| Ramp not on Celo | **Confirmed 28 Nov** | No bank cash-out in Ketryx; point witnesses to MiniPay cash-out |
| Judges read "independence" as overclaimed | Medium | State the trust model (6.0) up front in the README, PROTOCOL.md and the demo |
| Defamation claim from a NOT_CONFIRMED target | Low (hackathon), real at scale | Private reports, observation-only wording, nothing target-specific public or onchain |
| Gallery uploads or GPS spoofing | Medium | Personal handwritten codes, timing, duplicates, cross-witness matching; GPS is only a signal |
| Witness collusion with the target | Low–medium in small pools | Random draw from a committed seed, distinct nullifiers, pool ≥ 2× needed, conflict exclusion, strikes |
| Operator misbehaviour (forged commits, steered pool) | Trusted in v1 | Append-only audit log, pool hash onchain; v2 on-device keys |
| Vision misjudgement | Medium | Rule-based checks first; escalation on low agreement; operator review of DISPUTED |
| Live demo flakiness | Medium | Pre-recorded physical segment; live onchain and report segment |

### [VERIFY] items, in priority order

Phase 0 ran the read-only checks on 28 Nov 2026 (`pnpm day0:check`; results in `docs/VERIFY-RESULTS.md`).

| # | Item | Status |
|---|---|---|
| 1 | Self mainnet registration with Nigerian e-passports on typical witness phones | **Docs: supported** (NG, DSC + CSCA). **Open:** one real scan with `pnpm day0:self-passport --human 0x…` |
| 2 | Textile minimum trade size, USD₮ → cNGN on Celo | **Verified:** $1 minimum; $3 previews fine. One swap per job. |
| 3 | Textile Ramp sell on chainId 42220 | **Verified: not available.** Cash-out dropped. |
| 4 | MiniPay supports the EIP-712 signature `@x402/fetch` needs, and shows cNGN | **Open:** real phone, Phase 7 |
| 5 | SelfAgentRegistry ABI and agent-key encoding | **Verified:** SDK ABI + mainnet reads; key = `bytes32(uint256(uint160(addr)))`; `maxAgentsPerHuman` = 10 |
| 6 | USD₮ EIP-712 name and version for x402 `extra` | **Verified:** "Tether USD", "1" (DOMAIN_SEPARATOR match + x402 skill) |
| 7 | Telegram in-app camera honours `capture=environment` (Android and iOS) | **Open:** real phones, Phase 4 |
| 8 | `giveFeedback` on SelfReputationRegistry for witness agentIds (stretch) | Docs show `giveFeedback` on SelfReputationRegistry; untested |
| 9 | AskBots round 2 date (newsletter: Thu 3 Dec; event page: Fri 4 Dec) | **Open** |
| 10 | Celoscan verifier URL for `forge verify` | **Verified:** Etherscan V2 serves chain 42220 (needs an API key); Blockscout works without one |
| 11 | MiniPay Mini App registration process for ketryx.xyz | **Open:** Phase 7 |

Also confirmed: Celo block time is 1.00 s (the EVM `blockhash` window is about 4 minutes, §6.3); the x402 facilitator lists `eip155:42220`; the ERC-8004 Identity Registry is deployed at the documented address.

## 20. Traction plan and KPIs

- **Witness supply, concentrated:** pick 1–2 clusters where both witnesses and targets are dense. Examples: a phone and electronics market for STOCK_CHECK and SHOP_EXISTS, and an estate under construction for BUILD_STAGE.
  - Post one X post and one Telegram post tonight: "Earn cNGN checking shops near you. Needs an NFC e-passport, an NFC phone and Telegram."
  - Onboard in batches of 5 on calls.
- **Requester demand, matched to the clusters:**
  1. Lenders and loan officers checking a merchant's shop before a loan (lead use case; ideally one connects an agent).
  2. Online shoppers checking a vendor before paying.
  3. Diaspora checking a relative's shop or build.
  4. Small importers checking a supplier's warehouse.
  5. Other hackathon teams' agents through MCP or buy (ideally with a Self Agent ID, to show the verified tier).
- **Named users:** get two written quotes. One from a requester ("I was about to pay ₦X to a vendor that doesn't exist", or a loan officer's equivalent), and one from a witness ("I earned my first cNGN checking a shop on my street").
- **KPIs tracked live on the public stats counter** (aggregates only): jobs, distinct witnesses paid, distinct requesters, verified-tier agents served, tagged swaps, cNGN paid out, median time to verdict, escalation rate.

---

## 21. Demo script (2:45)

| Time | Scene |
|---|---|
| 0:00–0:20 | Hook: "I sent money to build a house. The photos were from someone else's site." Ketryx proves the people checking are distinct, verified humans nobody on the other side picked. |
| 0:20–0:45 | A lender's agent calls `ketryx_create_job` with its Self Agent ID and is served at the verified tier; an unverified agent asking for BUILD_STAGE is limited to Basic. The x402 payment settles, the job opens onchain and the seed is committed. |
| 0:45–1:20 | Pre-recorded: two witness phones ping; each witness writes their own code; split screen of both arriving and shooting; commitments land onchain. |
| 1:20–1:50 | Live: reveal; the private report shows two different handwritten codes in front of the same gate, agreement 0.91, CONFIRMED. |
| 1:50–2:15 | Live: the tagged Textile swap and two WitnessPaid events on Celoscan; a witness's phone shows the cNGN. |
| 2:15–2:35 | Fraud: the target tries to enrol a second agent from the same passport and is rejected as the same human. Then a real NOT_CONFIRMED job: no shop at the pin, only an empty lot. |
| 2:35–2:45 | Numbers: jobs, witnesses paid, requesters, verified agents served, swaps. One line on the trust model and v2 on-device keys. Close: "Agents can now see the physical world, through people they can trust." |

---

## 22. Submission checklist

1. Ketryx registered on ERC-8004 (agentId in the README and the submission).
2. Attribution tag wired in before the first transaction; `verifyTx` CI green.
3. PayTo (TREASURY) registered at enrollment.
4. Public repo builds from the README in under 10 minutes; contracts verified on Celoscan.
5. Tracks selected: Self Agent ID + Stablecoin Corridors, with each track's requirements met (section 2), including Self deciding who is served, paid and limited.
6. README sections:
   - the problem;
   - how it works;
   - **the trust model (operator-trusted in v1)**;
   - relayer architecture (signers vs gas payer, who holds keys);
   - the Self integration (witnesses and requester tiers);
   - the Textile flow;
   - metrics;
   - how you reached users.
7. Named users: requester and witness quotes, with permission.
8. Demo video, 2:45 max.
9. Following @Celo and @CeloDevs; launch post on X.
10. Both AskBots review issues addressed and closed, with links to the fixes.

---

## 23. Sources

- Event page: https://www.loops.house/agents-open-for-business
- Celo DevRel newsletter (27 Nov): https://celo-devs.beehiiv.com/p/agents-open-for-business-9-days-left-to-ship-your-agent
- Self Agent ID overview: https://docs.self.xyz/docs/agent-id/overview/
- Self SDK integration: https://docs.self.xyz/docs/agent-id/sdk-integration/
- Self registration modes: https://docs.self.xyz/docs/agent-id/registration-modes/
- Self service-operator guide: https://docs.self.xyz/docs/agent-id/guides/service-operator/
- Self smart contracts: https://docs.self.xyz/docs/agent-id/smart-contracts/
- Self supported countries: https://docs.self.xyz/docs/self-enterprise/reference/supported-countries
- x402 on Celo (skill): https://x402.celo.org/skill.md
- Textile FX docs: https://fx-docs.textilecredit.com/
- Textile RFQ v2: https://fx-docs.textilecredit.com/api/v2/rfq.html
- Textile authentication: https://fx-docs.textilecredit.com/api/v2/authentication.html
- Textile errors and limits: https://fx-docs.textilecredit.com/api/v2/errors.html
- Textile webhooks: https://fx-docs.textilecredit.com/api/v2/webhooks.html
- Textile Ramp overview: https://fx-docs.textilecredit.com/api/v2/ramp/
- Textile Ramp transfers: https://fx-docs.textilecredit.com/api/v2/ramp/transfers.html
- ERC-8004 on Celo: https://docs.celo.org/build-on-celo/build-with-ai/8004
- Attribution tags guide: https://github.com/celo-org/attribution-tags/blob/main/BUILDERS.md
- buy docs: https://usebuy.ai/docs
- Celo ramps directory: https://docs.celo.org/home/ramps
