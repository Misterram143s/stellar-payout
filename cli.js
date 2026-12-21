#!/usr/bin/env node
// Command line payout splitter.
// Usage:
//   node cli.js new-account
//   node cli.js balance
//   node cli.js send --file recipients.csv [--memo "mod payouts"] [--dry-run]
// The signer comes from --secret-file, STELLAR_SECRET, or a hidden prompt - never argv.
import { readFileSync } from "node:fs";
import { createFundedTestnetAccount, getBalanceXlm, buildPayout, sendPayout, explorerAccount } from "./src/payout.js";
import { splitEvenly } from "./src/lib.js";

function arg(name, fallback = undefined) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}
const has = (name) => process.argv.includes(`--${name}`);

// The signer never belongs in argv: command lines land in shell history and
// process listings. Order: --secret-file, then STELLAR_SECRET, then a hidden
// prompt when a terminal is attached. --secret still works but warns.
async function promptSecret() {
  if (!process.stdin.isTTY) {
    throw new Error(
      "no signer: pass --secret-file <path> or set STELLAR_SECRET (no terminal to prompt on)"
    );
  }
  process.stderr.write("testnet secret key (input hidden): ");
  const stdin = process.stdin;
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  let value = "";
  for await (const chunk of stdin) {
    for (const ch of chunk) {
      if (ch === "\r" || ch === "\n") {
        stdin.setRawMode(false);
        stdin.pause();
        process.stderr.write("\n");
        return value.trim();
      }
      if (ch === "\u0003") {
        stdin.setRawMode(false);
        process.stderr.write("\n");
        process.exit(1);
      }
      if (ch === "\u007f" || ch === "\b") {
        value = value.slice(0, -1);
        continue;
      }
      value += ch;
    }
  }
  return value.trim();
}

async function resolveSecret() {
  const fromFile = arg("secret-file");
  if (fromFile) {
    const secret = readFileSync(fromFile, "utf8").trim();
    if (!secret) throw new Error(`--secret-file ${fromFile} is empty`);
    return secret;
  }
  if (process.env.STELLAR_SECRET) return process.env.STELLAR_SECRET.trim();
  if (arg("secret")) {
    console.error(
      "warning: --secret on the command line is visible in shell history and process listings; use --secret-file or STELLAR_SECRET"
    );
    return arg("secret");
  }
  return promptSecret();
}

async function main() {
  const cmd = process.argv[2];
  if (!cmd || has("help")) {
    console.log(`stellar-payout

  new-account                       create and fund a testnet account (friendbot)
  balance                           show XLM balance
  send --file f.csv [--memo text] [--asset CODE:ISSUER] [--dry-run]
  split --addresses f.txt --total 10 [--memo text] [--dry-run]

signer (testnet only): --secret-file PATH, or STELLAR_SECRET in the environment,
or a hidden prompt when you run it in a terminal. Never pass a key in argv.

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
    const secret = await resolveSecret();
    const { Keypair } = await import("@stellar/stellar-sdk");
    const publicKey = Keypair.fromSecret(secret).publicKey();
    console.log(`${publicKey}  ${await getBalanceXlm(publicKey)} XLM`);
    return;
  }

  if (cmd === "send") {
    const secret = await resolveSecret();
    const file = arg("file");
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
    const secret = await resolveSecret();
    const file = arg("addresses");
    const total = arg("total");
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
