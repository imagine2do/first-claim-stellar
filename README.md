# First Claim — Recover a first reward without a manual trustline retry

**Status: testnet-only prototype.** The classic comparator is not the Soroban
submission. The router and independently implemented reward fixture compile to
Wasm and have completed two Stellar Testnet claims. No third-party compatibility
or mainnet readiness is claimed.
No real asset, personal wallet, company data or key is required or accepted.

A rewards operator already owes a newcomer an allocation, but the newcomer
cannot receive that issuer's asset until they have a trustline. First Claim
targets existing G-accounts on Stellar, and wraps a pre-existing reward
interface rather than redesigning an operator's reward ledger.

## How to run the classic comparator

Node 24, access to official Stellar Testnet Horizon and Friendbot:

```sh
npm ci
npm run demo
```

The comparator creates new throwaway accounts. DEMOUSD is a custom test asset,
not Circle USDC. It first forces an over-limit payout, then checks that the
recipient's reserve top-up and trustline were undone. It retries with a valid
limit and verifies 30 DEMOUSD and the 0.5 XLM top-up. Fee and sequence effects
are outside the recipient-state rollback assertion. It doesn't consume existing
Soroban allocations and is not a novelty claim. The script refuses to overwrite
an existing evidence file; run each repeat in a fresh checkout.

## Soroban route

The router verifies its configured reward asset against the reward contract,
checks a positive grant, optionally authorizes a bounded operator transfer, and
invokes that exact SAC's CAP-73 `trust` before executing the reward claim.
The successful claims use no intermediate transaction after the initial campaign
setup. Payout inventory failure was observed in Soroban simulation; it was not
included in a ledger. The separate classic comparator has a ledger-included
rollback. The funds
become part of the recipient's XLM balance; this is a **top-up**, not native
sponsorship. The claim requires the recipient's approval. The sponsor also has
to authorize a top-up. The cap assumes the existing G-account is no more than
0.5 XLM short; account activation and fee-free claims are outside scope.

```sh
npm ci
npm run verify
```

The verification command builds the contracts and executes an isolated Stellar
Testnet run. Before any production use, require TTL management or a
durable campaign-specific sponsor-use limit, budget/rate policy, confirmation
handling, independent review and exact integration test against the chosen
operator. The fixture is independent, not Surge code.

## Verified Testnet evidence

Run `npm run evidence` to look up the ledger records without signing anything.
The full IDs and results are in [Soroban evidence](examples/verified-soroban.json)
and [classic comparator evidence](examples/verified-classic.json).

- Router: `CDHEOACRAWP5WGTRCZL4OFIP6WWMQ2V53XOQXSZJQVD25XBUN3S2IDLA`
- Independent reward fixture: `CB3TNOSNFH6ELZUKGEHSVN6VEFV4UUWZ6IYXCFJUZIDNX4XNN2ZGIGBM`
- [First claim transaction](https://horizon-testnet.stellar.org/transactions/754c4ae820047fc23b1fd6561c93a8e8ffb73e317871b4140fc6f9bf5a6e08e4):
  normal claim simulated as failing without a line; the router then paid
  30 DEMOUSD and the recipient's resulting XLM balance was 1.5 XLM.
- [Recovered claim transaction](https://horizon-testnet.stellar.org/transactions/7d5a1d0ff2d681d126d7dc4a0fa42ed22ec1dc92e4e0fe053a214b3d07f1aa88):
  an empty payout vault was rejected by Soroban simulation; the recipient
  still had 1 XLM, no DEMOUSD line and its allocation. After refilling the vault,
  the claim succeeded with the same recipient and allocation.
- A repeat Soroban claim without a pending allocation was rejected in simulation.
- [Ledger-included classic rollback](https://horizon-testnet.stellar.org/transactions/cafbedd8003fb20ee67c0dfe43abd93e96ed2892dc1eed8a5896f544045e455d):
  an over-limit payout failed; recipient XLM and trustline were unchanged.
  This baseline is not a Soroban rollback proof.

Testnet resets or retention policies may expire these records; `npm run verify`
creates new throwaway accounts and reproduces the checks.

## Prior art

- [CAP-73](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0073.md)
  added SAC trustline creation. We don't claim to have invented it.
- [Authline (SCF #44)](https://communityfund.stellar.org/project/authline-stellar-asset-onboarding-yh4)
  documents issuer-side onboarding and an EURCV deployment; its
  [Trustline Onboarder repo](https://github.com/zbagdzevicius/trustline-onboarder)
  also describes sponsored first receipts. First Claim's narrower target is the integration
  with an operator's existing allocation lifecycle and verifiable failure/retry,
  not generic onboarding. This difference is a hypothesis until demonstrated.
- [Surge's public escrow spec](https://github.com/Surge-Org/Surge/blob/main/contracts/wave_escrow/SPEC.md#validation)
  documents the missing-trustline case. It is problem evidence, not a partner
  or compatibility claim.

Implementation and tests were developed with AI assistance during the hackathon window. Earlier work was research and is not counted as build evidence.
