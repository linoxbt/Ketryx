# Ketryx build phases

The 9-day plan from `SPEC.md` §18, split into 8 phases. Each phase ends with something that runs and an exit check that must pass before the next phase starts. Phases follow the job's own path through the system: foundations → contract → paid job → witnesses → evidence → verdict → payout → requester surfaces.

| Phase | Name | Target date | Spec sections | Status |
|---|---|---|---|---|
| 0 | Foundations and day-0 checks | Sat 28 Nov | 2, 11, 15, 16, 19 | **Code done.** Operator steps pending (passport scan, enrollment, ERC-8004) |
| 1 | KetryxJobs contract | Sun 29 Nov | 7 | **Code done**, 56 forge tests + Anvil E2E green. Sepolia/mainnet deploy pending keys |
| 2 | API core: quote, paid jobs, requester tiers | Mon 30 Nov | 8.1, 8.2, 8.4, 8.5, 13 | **Code done**: 17 API + 5 worker + 6 server tests on real Postgres; x402 flow and Anvil openJob green. Live payment pending keys |
| 3 | Witness onboarding: Telegram bot + Self | Mon 30 Nov – Tue 1 Dec | 4.1, 6.2, 8.3, 9 | Next |
| 4 | Draw, capture, commit and reveal | Tue 1 Dec | 4.4, 6.3–6.5, 8.6, 9 | |
| 5 | Scoring and verdict | Wed 2 Dec | 6.6, 6.7, 11.9 | |
| 6 | Settlement: Textile swap and payouts | Wed 2 Dec | 6.8, 11.4 | |
| 7 | Requester surfaces, docs and submission | Thu 3 – Mon 7 Dec | 10, 20–22 | |

Phases 3 and 4 overlap with 2, because the bot and Mini App don't depend on the paid-job API. The **walking skeleton** (one crude job end to end on mainnet, with operator scripts filling the gaps) is assembled from phases 1, 2 and 6 by Mon 30 Nov.

---

## Phase 0: Foundations and day-0 checks

**Goal:** a monorepo where every later phase plugs in, shared logic that must match byte-for-byte between server, contract and auditors, and answers to the [VERIFY] items that could kill the plan.

**Build**
- pnpm monorepo, TypeScript, Vitest, CI.
- `packages/core`: canonical JSON, hashing (manifest, commitment, seed commit, spec and report hashes), EIP-712 `Commit` types, the random draw ordering, personal challenge codes, job-type catalogue and pricing, requester tiers, the job state machine, geo helpers (haversine, geohash), zod schemas.
- `packages/chain`: Celo chain config and addresses, attribution-tagged operator wallet client, Self registry reads, ERC-20 reads, Textile RFQ client (preview, request with takerProof, submit, status) and the swap-data tag helper, ERC-8004 ABI.
- `scripts/day0`: the read-only check suite, the Self passport test, ERC-8004 registration, `verifyTx` attribution check.
- `agent-card.json`, `.env.example`, README.

**Manual (operator, not code)**
- Loops House enrollment → `KETRYX_TAG`, PayTo = TREASURY.
- x402 facilitator key, Anthropic key, Telegram bot, Supabase/Railway/Vercel/Sentry projects.
- One real Nigerian e-passport through `pnpm day0:self-passport` on a real phone.
- ERC-8004 registration with `pnpm day0:erc8004-register` once `agent-card.json` is hosted.
- Post the witness call.

**Exit check:** `pnpm test` and `pnpm typecheck` green in CI; `pnpm day0:check` run and recorded in `docs/VERIFY-RESULTS.md`.

## Phase 1: KetryxJobs contract

**Build:** `packages/contracts` (Foundry): KetryxJobs.sol as in §7 (record-only fees, commit-reveal, onchain distinct-nullifier check, ecrecover + `getAgentId` signer check, payout to the Self agent owner, `recordRefund`, cancel, pause). Mock Self registry. Unit + fuzz tests. Cross-language vectors. Tagged deploy script for Sepolia and mainnet; Celoscan/Blockscout verification. Generated TypeScript bindings into `packages/chain`. Local Anvil end-to-end run.

**Done (28 Nov):** everything above runs green locally and in CI. **Remaining (operator):** fund a deployer, set `ADMIN_ADDRESS`, `OPERATOR_ADDRESS`, `SETTLER_ADDRESS`, `KETRYX_TAG`, then `deploy:sepolia -- --mock-cngn`, `deploy:celo`, and verify the source.

**Exit check:** contract tests green, including a cross-check that the Solidity commitment and EIP-712 digest equal the `packages/core` values; deployed and verified on mainnet; the `openJob` tx passes `verifyTx`.

## Phase 2: API core

**Build:** `apps/api` (Hono): Postgres schema and migrations (§13), `GET /v1/quote` with coverage, `POST /v1/jobs` behind x402 (explicit USD₮ asset), requester tiering with `SelfAgentVerifier` (§8.5), `GET /v1/jobs/:id` and `/report` behind the access token, `/v1/stats`, `/.well-known/agent-card.json`, `/health`. pg-boss wiring in `apps/workers`. The funded job calls `openJob` through the tagged client.

**Exit check:** a real x402 payment on mainnet creates a job row and an onchain `JobOpened`; an unverified agent is refused BUILD_STAGE; a Self-signed agent is accepted.

**Done (28 Nov):** `packages/server` (schema, migrations, append-only audit log, sealing, pg-boss), `apps/api` (all §8.1 routes except feedback, pre-payment order checks, x402 seller with per-type USD₮ price and afterSettle recording, Self requester tiers, human sessions), `apps/workers` (idempotent open-job). Tested with real EIP-3009 payments against a stand-in facilitator, a live 402 challenge from the real Celo facilitator, and openJob on Anvil. **Remaining (operator):** X402_API_KEY, a deployed KetryxJobs, Railway/Supabase, then one real mainnet payment.

## Phase 3: Witness onboarding

**Build:** `apps/bot` (grammY): `/start`, rules, payout wallet, Self `linked` registration, `waitForCompletion`, `exportKey` within 30 minutes, key sealed with AES-256-GCM, freshness and one-witness-per-nullifier checks, zones and availability. Witness API routes in `apps/api` with Telegram `initData` HMAC auth. Proof-refresh cron.

**Exit check:** three real people onboarded on mainnet; a second agent from the same passport is rejected.

## Phase 4: Draw, capture, commit and reveal

**Build:** draw worker (eligible pool, pool ≥ 2× needed, seed ordering, invitations, 10-minute timeouts), `assign` onchain; `apps/miniapp` (Invitation, Capture with GPS, offline queue, Review and commit, Earnings); signed upload URLs to Supabase Storage; manifest + EIP-712 commit relay; commit-deadline and reveal workers.

**Exit check:** two witnesses complete a job; both commitments and reveals are onchain; photo hashes match the revealed manifests.

## Phase 5: Scoring and verdict

**Build:** `packages/consensus`: rule-based checks (integrity, timing, location, perceptual-hash duplicates, EXIF, code), the Anthropic vision call with forced tool output, decision rules (§6.7), escalation draw, `finalize` onchain. Fixture set of 20 real and 20 adversarial submissions.

**Exit check:** fixtures pass (screen-shown code, reused photo, wrong location and disagreement all caught); a real job reaches CONFIRMED.

## Phase 6: Settlement

**Build:** settle worker: Textile firm quote (takerProof), approve `takerPays`, broadcast the tagged swap, `/submit`, poll to filled, `payout` onchain, Telegram receipt. Refund path through TREASURY + `recordRefund`. CI attribution check over every audit-log tx hash.

**Exit check:** a real job settles end to end: tagged swap, `WitnessPaid` events, cNGN in witness wallets.

## Phase 7: Requester surfaces, docs and submission

**Build:** `apps/web` (Vite static: `/check`, `/j/:id`, registered as a MiniPay Mini App); `packages/mcp` (`@ketryx/mcp`); buy listing PR; README, PROTOCOL.md (trust model first), RELAYER.md, PRIVACY.md, DEMO.md; demo recording.

**Exit check:** submission checklist (§22) complete.
