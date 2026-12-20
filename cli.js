#!/usr/bin/env node
// Command line payout splitter.
// Usage:
//   node cli.js new-account
//   node cli.js balance --secret S...
//   node cli.js send --secret S... --file recipients.csv [--memo "mod payouts"] [--dry-run]
import { readFileSync } from "node:fs";
import { createFundedTestnetAccount, getBalanceXlm, buildPayout, sendPayout, explorerAccount } from "./src/payout.js";
import { splitEvenly } from "./src/lib.js";

function arg(name, fallback = undefined) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}
const has = (name) => process.argv.includes(`--${name}`);

async function main() {
  const cmd = process.argv[2];
  if (!cmd || has("help")) {
    console.log(`stellar-payout

  new-account                       create and fund a testnet account (friendbot)
  balance --secret S...             show XLM balance
  send --secret S... --file f.csv [--memo text] [--asset CODE:ISSUER] [--dry-run]
  split --secret S... --addresses f.txt --total 10 [--memo text] [--dry-run]

recipients.csv lines: address,amount   (# comments allowed)
addresses.txt lines: one address per line`);
    return;
  }

  if (cmd === "new-account") {
    const acct = await createFundedTestnetAccount();
    console.log(JSON.stringify({ ...acct, explorer: explorerAccount(acct.publicKey) }, null, 2));
    return;
  }

  if (cmd === "balance") {
    const secret = arg("secret") || process.env.STELLAR_SECRET;
    if (!secret) throw new Error("--secret or STELLAR_SECRET required");
    const { Keypair } = await import("@stellar/stellar-sdk");
    const publicKey = Keypair.fromSecret(secret).publicKey();
    console.log(`${publicKey}  ${await getBalanceXlm(publicKey)} XLM`);
    return;
  }

  if (cmd === "send") {
    const secret = arg("secret") || process.env.STELLAR_SECRET;
    const file = arg("file");
    if (!secret) throw new Error("--secret or STELLAR_SECRET required");
    if (!file) throw new Error("--file recipients.csv required");
    const input = readFileSync(file, "utf8");
    const memo = arg("memo", "");
    const assetSpec = arg("asset", "XLM");
    const dryRun = has("dry-run");

    if (dryRun) {
      const built = await buildPayout({ sourceSecret: secret, recipientsInput: input, memo, assetSpec, dryRun: true });
      console.log(
        JSON.stringify(
          {
            dryRun: true,
            source: built.source,
            recipients: built.recipients.length,
            duplicatesMerged: built.mergedCount,
            totalXlm: built.total,
            asset: built.asset,
            balanceXlm: built.balanceXlm,
            unsignedHash: built.hash,
          },
          null,
          2
        )
      );
      return;
    }

    const res = await sendPayout({ sourceSecret: secret, recipientsInput: input, memo, assetSpec });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === "split") {
    const secret = arg("secret") || process.env.STELLAR_SECRET;
    const file = arg("addresses");
    const total = arg("total");
    if (!secret) throw new Error("--secret or STELLAR_SECRET required");
    if (!file) throw new Error("--addresses addresses.txt required");
    if (!total) throw new Error("--total XLM required");
    const addresses = readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"));
    const rows = splitEvenly(addresses, total).map((r) => `${r.address},${r.amount}`).join("\n");
    const memo = arg("memo", "");
    const assetSpec = arg("asset", "XLM");
    if (has("dry-run")) {
      const built = await buildPayout({ sourceSecret: secret, recipientsInput: rows, memo, assetSpec, dryRun: true });
      console.log(JSON.stringify({ dryRun: true, recipients: built.recipients.length, each: built.recipients[0]?.amount, totalXlm: built.total }, null, 2));
      return;
    }
    const res = await sendPayout({ sourceSecret: secret, recipientsInput: rows, memo, assetSpec });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  throw new Error(`unknown command: ${cmd}`);
}

main().catch((e) => {
  console.error(`error: ${e.message}`);
  process.exit(1);
});
