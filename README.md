# Ketryx

A ground-truth network where agents buy physical-world verification from distinct, Self-verified human witnesses, settled in cNGN on Celo.

Pay over x402, and Ketryx sends distinct, Self-verified humans the target didn't choose to look at a real place, compares what they saw, sends the verdict to the requester, and pays the witnesses in cNGN, with every step recorded on Celo.

> **Status:** Phases 0–1 of 8 built (foundations, day-0 checks, KetryxJobs contract). Next: API core. Built for *Agents Open for Business* (Celo × Loops House): Self Agent ID and Stablecoin Corridors tracks.

## Trust model (v1)

Ketryx proves onchain that the witnesses on a job are **distinct humans** (Self nullifiers), **not chosen by the target** (committed random draw), and **couldn't copy each other** (evidence commit-reveal). In v1 the **operator is trusted**: Ketryx holds the witnesses' encrypted agent keys and builds the eligible pool. See [`docs/SPEC.md` §6.0](docs/SPEC.md#60-trust-model-v1).

## Docs

- [`docs/SPEC.md`](docs/SPEC.md): build specification v1.1 ([PDF](docs/Ketryx_Build_Spec_v1.1.pdf))
- [`docs/PHASES.md`](docs/PHASES.md): the 8 build phases and their exit checks
- [`docs/VERIFY-RESULTS.md`](docs/VERIFY-RESULTS.md): day-0 checks against Celo mainnet

## Repository

```
packages/
  core/      canonical JSON, hashing, EIP-712 commit types, random draw, challenge codes,
             job catalogue and pricing, requester tiers, state machine, geo, zod schemas
  chain/     Celo addresses, attribution-tagged wallet client, Self registry reads,
             Textile RFQ client, x402 asset config, ERC-8004 ABI, KetryxJobs ABI
  contracts/ KetryxJobs.sol (Foundry), unit + fuzz tests, cross-language vectors,
             tagged deploy script, Anvil end-to-end run (see its README)
scripts/day0/
  check.ts            read-only checks of the spec's [VERIFY] items
  self-passport.ts    real e-passport through Self registration (linked mode)
  erc8004-register.ts register Ketryx in the ERC-8004 Identity Registry
  verify-tags.ts      fail if any transaction lacks the attribution tag
agent-card.json       ERC-8004 registration file
```

Coming in later phases: `packages/consensus`, `packages/mcp`, `apps/api`, `apps/workers`, `apps/bot`, `apps/miniapp`, `apps/web`.

## Develop

Requires Node 22 and pnpm 10.

```bash
git submodule update --init --recursive   # forge-std + OpenZeppelin
pnpm install
pnpm test          # unit tests
pnpm typecheck
cp .env.example .env
pnpm day0:check    # read-only checks against Celo mainnet
```

### Day-0 operator steps

```bash
# 1. A real Nigerian e-passport through Self (needs the Self app on an NFC phone)
pnpm day0:self-passport --human 0xYOUR_PAYOUT_WALLET

# 2. After hosting agent-card.json at https://api.ketryx.xyz/.well-known/agent-card.json
#    (needs ERC8004_OWNER_PK and KETRYX_TAG in .env)
pnpm day0:erc8004-register

# 3. Check any transaction carries the Ketryx attribution tag
pnpm verify-tags 0xTX_HASH
```

## Licence

MIT
