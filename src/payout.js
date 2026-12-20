// Network layer: everything that talks to Stellar testnet.
import {
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  Asset,
  Memo,
  BASE_FEE,
} from "@stellar/stellar-sdk";
import {
  checkAffordability,
  mergeDuplicates,
  parseRecipients,
  totalStroops,
  fromStroops,
  parseAsset,
  splitEvenly,
} from "./lib.js";

export const HORIZON_URL = process.env.HORIZON_URL || "https://horizon-testnet.stellar.org";
export const FRIENDBOT_URL = process.env.FRIENDBOT_URL || "https://friendbot.stellar.org";
export const NETWORK = process.env.STELLAR_NETWORK === "public" ? Networks.PUBLIC : Networks.TESTNET;

export const server = new Horizon.Server(HORIZON_URL);

/** Create a throwaway testnet keypair and fund it with friendbot. Testnet only. */
export async function createFundedTestnetAccount() {
  if (NETWORK !== Networks.TESTNET) throw new Error("refusing to auto-create accounts on mainnet");
  const pair = Keypair.random();
  const res = await fetch(`${FRIENDBOT_URL}?addr=${encodeURIComponent(pair.publicKey())}`);
  if (!res.ok) throw new Error(`friendbot failed: ${res.status} ${await res.text()}`);
  const body = await res.json();
  return { publicKey: pair.publicKey(), secret: pair.secret(), fundedTx: body.hash };
}

export async function getBalanceXlm(publicKey) {
  const account = await server.loadAccount(publicKey);
  const native = account.balances.find((b) => b.asset_type === "native");
  return native ? native.balance : "0";
}

/**
 * Build (not submit) a single transaction that pays every recipient.
 * Returns { tx, recipients, total, source }.
 */
export async function buildPayout({ sourceSecret, recipientsInput, memo = "", assetSpec = "XLM", dryRun = false }) {
  const source = Keypair.fromSecret(sourceSecret);
  const sourcePublic = source.publicKey();

  const asset = parseAsset(assetSpec);
  const assetObj = asset ? new Asset(asset.code, asset.issuer) : Asset.native();
  const parsed = parseRecipients(recipientsInput);
  if (parsed.errors.length) {
    const err = new Error(`invalid recipients:\n- ${parsed.errors.join("\n- ")}`);
    err.errors = parsed.errors;
    throw err;
  }
  const { recipients, mergedCount } = mergeDuplicates(parsed.recipients);

  const account = await server.loadAccount(sourcePublic);
  const balanceXlm = (account.balances.find((b) => b.asset_type === "native") || {}).balance || "0";
  const afford = checkAffordability({ balanceXlm, recipients });
  if (!afford.ok) {
    throw new Error(
      `not enough XLM: need ${fromStroops(afford.total)}, spendable ${fromStroops(afford.available)}`
    );
  }

  const builder = new TransactionBuilder(account, {
    fee: String(Number(BASE_FEE) * Math.max(recipients.length, 1)),
    networkPassphrase: NETWORK,
  }).setTimeout(60);

  for (const r of recipients) {
    builder.addOperation(
      Operation.payment({
        destination: r.address,
        asset: assetObj,
        amount: r.amount,
      })
    );
  }
  if (memo) builder.addMemo(Memo.text(memo.slice(0, 28)));

  const tx = builder.build();
  tx.sign(source);

  return {
    tx,
    xdr: tx.toXDR(),
    hash: tx.hash().toString("hex"),
    source: sourcePublic,
    recipients: recipients.map((r) => ({ address: r.address, amount: r.amount })),
    mergedCount,
    total: fromStroops(totalStroops(recipients)),
    asset: asset ? `${asset.code}:${asset.issuer}` : "XLM",
    balanceXlm,
    dryRun,
  };
}

/** Build and submit. Returns the submitted transaction with its hash. */
export async function sendPayout({ sourceSecret, recipientsInput, memo = "", assetSpec = "XLM" }) {
  const built = await buildPayout({ sourceSecret, recipientsInput, memo, assetSpec });
  const res = await server.submitTransaction(built.tx);
  return {
    hash: res.hash,
    ledger: res.ledger,
    successful: res.successful,
    explorer: explorerTx(res.hash),
    recipients: built.recipients,
    total: built.total,
  };
}

export function explorerTx(hash) {
  const base =
    NETWORK === Networks.PUBLIC ? "https://stellar.expert/explorer/public" : "https://stellar.expert/explorer/testnet";
  return `${base}/tx/${hash}`;
}

export function explorerAccount(publicKey) {
  const base =
    NETWORK === Networks.PUBLIC ? "https://stellar.expert/explorer/public" : "https://stellar.expert/explorer/testnet";
  return `${base}/account/${publicKey}`;
}
