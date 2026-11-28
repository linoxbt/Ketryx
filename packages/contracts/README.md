# @ketryx/contracts

`KetryxJobs.sol`: the onchain record of every Ketryx job (SPEC §7). Foundry, Solidity 0.8.24, OpenZeppelin 5.6.1.

## What the contract guarantees

The operator is trusted to run the draw and relay witness signatures (SPEC §6.0). The contract still makes it impossible for the operator to:

- assign two agents of the same human to one job (`getHumanNullifier` checked pairwise in `assign` / `addWitness`; this matters because Self mainnet allows 10 agents per passport);
- assign an agent whose Self proof has expired (`isProofFresh`);
- accept evidence not signed by the assigned agent's own key (EIP-712 + `getAgentId(bytes32(uint160(signer)))`);
- change a commitment, or reveal evidence that doesn't match it;
- reveal before every witness has committed or the commit deadline has passed;
- finalize CONFIRMED / NOT_CONFIRMED / DISPUTED with fewer than two revealed submissions;
- pay a witness twice, pay an unrevealed witness, or **pay anyone other than the witness agent's NFT owner** (in Self `linked` mode, the human's own wallet);
- record refunds above the fee, or record the same x402 payment for two jobs.

It never holds USD₮. cNGN is pulled from SETTLER at payout.

## Commands

```bash
pnpm --filter @ketryx/contracts build      # forge build
pnpm --filter @ketryx/contracts test       # forge test (unit, fuzz, cross-language vectors)
pnpm --filter @ketryx/contracts e2e        # full job on a local Anvil chain via @ketryx/core + @ketryx/chain
pnpm --filter @ketryx/contracts vectors    # regenerate test/fixtures/vectors.json from @ketryx/core
pnpm --filter @ketryx/contracts bindings   # write the ABI into packages/chain/src/ketryxJobs.ts
```

Foundry is installed from npm (`@foundry-rs/forge`, `@foundry-rs/anvil`) so CI and every machine use 1.7.1. Libraries are git submodules pinned in `foundry.lock`; clone with `--recurse-submodules` or run `git submodule update --init --recursive`.

## Tests

- `test/KetryxJobs.t.sol`: every rule above, escalation, refunds, cancel, pause, access control, and fuzz tests for reveal preimages, distinct nullifiers and refund bounds.
- `test/Vectors.t.sol`: checks the contract against values and a real witness signature produced by `@ketryx/core` (`test/fixtures/vectors.json`); `test/vectors.test.ts` fails if `@ketryx/core` drifts from the committed fixture.
- `e2e/local.ts`: deploy → open → committed-seed draw → assign → EIP-712 commits → reveal → finalize → payout on Anvil (chain id 42220), then checks all transactions carry the attribution tag.

## Deploy

Deployments go through `deployTagged` in `@ketryx/chain`, because `withAttribution` doesn't wrap viem's `deployContract`. The tag sits after the constructor arguments and the E2E run proves they still decode.

```bash
# .env at the repo root: DEPLOYER_PK, ADMIN_ADDRESS, OPERATOR_ADDRESS, SETTLER_ADDRESS, KETRYX_TAG
pnpm --filter @ketryx/contracts build
pnpm --filter @ketryx/contracts deploy:sepolia -- --mock-cngn   # Celo Sepolia has no cNGN
pnpm --filter @ketryx/contracts deploy:celo                     # mainnet
```

Each run writes `deployments/<chainId>.json` with the address, transaction and ABI-encoded constructor arguments.

After deploying:

1. Set `KETRYX_JOBS_ADDRESS` in `.env`.
2. From SETTLER, approve cNGN to the contract.
3. Verify the source, either way:

```bash
# Celoscan via Etherscan V2 (needs ETHERSCAN_API_KEY from etherscan.io)
forge verify-contract <address> src/KetryxJobs.sol:KetryxJobs --chain 42220 \
  --constructor-args <constructorArgs from deployments/42220.json> \
  --verifier etherscan --etherscan-api-key $ETHERSCAN_API_KEY

# Blockscout (no key)
forge verify-contract <address> src/KetryxJobs.sol:KetryxJobs --chain 42220 \
  --constructor-args <constructorArgs> \
  --verifier blockscout --verifier-url https://celo.blockscout.com/api/
```
