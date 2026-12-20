# Stellar Payout Splitter

Pay a whole team in **one Stellar transaction**. Built for community payouts: moderators, contributors, bounty winners. Instead of sending one payment per person, you paste a list and send them all at once.

Built for the **Stellar Hacks: Full Orbit** hackathon.

## Why

Community leads pay people in small amounts, often, across many addresses. Doing that one payment at a time is slow and expensive in fees, and it leaves no single record of a payout run. This tool turns a list of `address,amount` into a single transaction with one operation per recipient, so a payout run is one hash, one ledger entry, and one thing to share with your community.

## What works today

- Build a payout from a CSV / text list: `address,amount` per line, `#` comments allowed.
- Merge duplicate addresses so nobody is paid twice by accident.
- Check the source account can cover the payout while keeping the minimum reserve.
- Preview before sending (dry run, nothing is submitted).
- Send as a single transaction (up to 100 recipients per transaction, a Stellar protocol limit).
- Split a total evenly across a list of addresses, with the remainder going to the first so the sum is exact.
- Native XLM or any issued asset (`CODE:ISSUER`).
- Optional text memo (28 chars).
- CLI and a small browser UI.
- Unit tests for the amount, parsing, merging and affordability logic.

## Verified on testnet

Real payout run, 3 recipients, one transaction:

- Transaction: `261bca5e135cd24e683176e4a8fd33dfd85fa16335dd3a1e3a72a624e77f3b52`
- Ledger: `6353120`
- Explorer: https://stellar.expert/explorer/testnet/tx/261bca5e135cd24e683176e4a8fd33dfd85fa16335dd3a1e3a72a624e77f3b52
- Source account (friendbot funded): `GBT66EW6KCO25HFK4NSC23LIVB6TGSLLWGDOZLEAYM6JQR2OJPJXR2WI`
- Recipients: `GDFOGTC…TDS3` 1.5 XLM, `GDYBQOP…JD4J` 2.5 XLM, `GAMPUWX…KGPV` 1 XLM (5 XLM total)
- Second run, the even-split path, 3 XLM across 3 addresses: `cdc27b03ef3e10232b3b4120c20086bbebfd1afeb7e4be78fa600a23421fc2ed` (ledger 6353152)

## How to run

Requires Node 18+ (tested on Node 22).

```bash
git clone <this repo>
cd stellar-payout
npm install
npm test          # unit tests
```

Create and fund a testnet account:

```bash
node cli.js new-account
```

That prints a public key, a testnet secret key, and the friendbot transaction that funded it.

Put your recipients in a CSV:

```
# examples/mods.csv
GDFOGTCJSJ3DEZ76Y6HHQMLF2YYMURDC2PWTLG6D2YVGJ5XFG2D6TDS3,1.5
GDYBQOPTIARPOSKT5GM26YKQG3EZUK5RWE7N5DGH7YEH65IPHSQVJD4J,2.5
GAMPUWXTGSYLSRMQBMJRVPXS6RSTCBWUS54TIJKTAT3BSEVN653YKGPV,1
```

Or split a total evenly across a list of addresses:

```bash
node cli.js split --secret S... --addresses examples/mods-addresses.txt --total 3 --memo "split test"
```

Preview, then send:

```bash
node cli.js send --secret S... --file examples/mods.csv --memo "mod payouts" --dry-run
node cli.js send --secret S... --file examples/mods.csv --memo "mod payouts"
```

Or use the browser UI:

```bash
npm start          # http://localhost:3000
```

The UI creates a funded testnet account, takes the recipient list, previews it, and sends. The secret key stays in the browser tab; nothing is stored server-side.

Environment variables: `HORIZON_URL` (default `https://horizon-testnet.stellar.org`), `FRIENDBOT_URL`, `STELLAR_NETWORK` (`testnet` by default; set to `public` only if you know what you are doing), `PORT`.

## Unfinished / known limits

- **No Soroban contract yet.** This version uses native XLM payments through Horizon, not a smart contract. A contract-based version (escrow that releases on approval, or a payout registry with per-run history) is the natural next step and is not built.
- **Issued assets are untested against a live issuer.** The code path takes `CODE:ISSUER`, but I only ran native XLM payouts on testnet.
- **No scheduling or retries.** If a transaction fails you see the error and run it again.
- **Secret keys are passed on the command line** in the CLI examples. Fine for a testnet demo, not what you would do in production; a real version would read from a keystore or a hardware signer.
- **The UI has no accounts or persistence.** Every reload starts fresh.

## Tests

`npm test` runs the unit tests (amount parsing, duplicate merging, even split, affordability, asset parsing). CI runs the same command on every push.

## How it is put together

```
cli.js             command line entry point
server.js          tiny HTTP server for the demo UI (no framework)
src/lib.js         pure logic: parsing, stroop math, merging, affordability (unit tested)
src/payout.js      Stellar network layer: build, sign, submit, balances
public/index.html  the demo UI
test/lib.test.js   unit tests
examples/mods.csv  sample payout list
```

Judging notes: `src/lib.js` holds all the arithmetic and validation so it can be tested without a network. Amounts are handled in stroops as `BigInt`, so there is no floating point rounding. `checkAffordability` keeps the account's minimum reserve so a payout cannot drain the source below the Stellar minimum balance.

## License

MIT
