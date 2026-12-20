// Pure helpers, no network calls. Everything here is unit tested.

export const STROOPS_PER_XLM = 10_000_000n;
export const MAX_OPS_PER_TX = 100;
export const BASE_RESERVE_XLM = 0.5; // base reserve per account on Stellar
export const MIN_ACCOUNT_BALANCE_XLM = 1; // 2 * base reserve for a new account

/**
 * Convert a decimal XLM amount ("1.5", 1.5) to stroops as BigInt.
 * Throws on negative, NaN, or more than 7 decimal places.
 */
export function toStroops(amount) {
  const s = String(amount).trim();
  if (!/^\d+(\.\d{1,7})?$/.test(s)) {
    throw new Error(`invalid XLM amount: ${amount}`);
  }
  const [whole, frac = ""] = s.split(".");
  const padded = (frac + "0000000").slice(0, 7);
  return BigInt(whole) * STROOPS_PER_XLM + BigInt(padded);
}

/** Stroops (BigInt or string) back to a display string with 7 dp trimmed. */
export function fromStroops(stroops) {
  const v = BigInt(stroops);
  const whole = v / STROOPS_PER_XLM;
  const frac = (v % STROOPS_PER_XLM).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/**
 * Parse a recipient list. Accepts an array of objects, or CSV text with
 * "address,amount" per line and # comments.
 * Returns { recipients, errors }.
 */
export function parseRecipients(input) {
  const rows = Array.isArray(input)
    ? input
    : String(input)
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"))
        .map((l) => {
          const [address, amount] = l.split(",").map((p) => (p || "").trim());
          return { address, amount };
        });

  const errors = [];
  const recipients = [];

  rows.forEach((row, i) => {
    const address = String(row.address ?? "").trim();
    const amount = String(row.amount ?? "").trim();
    if (!address) return errors.push(`row ${i + 1}: missing address`);
    if (!amount) return errors.push(`row ${i + 1}: missing amount`);
    let stroops;
    try {
      stroops = toStroops(amount);
    } catch (e) {
      return errors.push(`row ${i + 1}: ${e.message}`);
    }
    if (stroops <= 0n) return errors.push(`row ${i + 1}: amount must be above zero`);
    recipients.push({ address, amount, stroops });
  });

  if (recipients.length > MAX_OPS_PER_TX) {
    errors.push(`${recipients.length} recipients exceeds the ${MAX_OPS_PER_TX} operations a single transaction allows`);
  }

  return { recipients, errors };
}

/** Sum a recipient list's stroops. */
export function totalStroops(recipients) {
  return recipients.reduce((acc, r) => acc + r.stroops, 0n);
}

/**
 * Merge duplicate addresses so one address gets one payment operation.
 * Returns { recipients, merged: [{address, amount}] }.
 */
export function mergeDuplicates(recipients) {
  const byAddress = new Map();
  for (const r of recipients) {
    const prev = byAddress.get(r.address);
    byAddress.set(r.address, prev ? prev + r.stroops : r.stroops);
  }
  const merged = [...byAddress.entries()].map(([address, stroops]) => ({
    address,
    stroops,
    amount: fromStroops(stroops),
  }));
  return { recipients: merged, mergedCount: recipients.length - merged.length };
}

/**
 * Work out whether the source account can cover the payout.
 * spendable = balance - minimum reserve kept for the account itself.
 */
export function checkAffordability({ balanceXlm, recipients, reserveXlm = MIN_ACCOUNT_BALANCE_XLM }) {
  const balance = toStroops(balanceXlm);
  const reserve = toStroops(reserveXlm);
  const total = totalStroops(recipients);
  const available = balance - reserve;
  return {
    total,
    available,
    ok: available >= total,
    shortfall: available >= total ? 0n : total - available,
  };
}

/** Short human summary used by the CLI and the web page. */
export function summarize(recipients) {
  const total = totalStroops(recipients);
  return {
    count: recipients.length,
    totalXlm: fromStroops(total),
    largest: recipients.length
      ? recipients.reduce((a, b) => (b.stroops > a.stroops ? b : a)).address
      : null,
  };
}

/**
 * Split a total amount equally across a list of addresses.
 * The remainder (when the total does not divide evenly at 7dp) goes to the
 * first address so the sum is always exactly the requested total.
 */
export function splitEvenly(addresses, totalXlm) {
  const list = addresses.map((a) => String(a).trim()).filter(Boolean);
  if (!list.length) throw new Error("splitEvenly needs at least one address");
  const total = toStroops(totalXlm);
  if (total <= 0n) throw new Error("total must be above zero");
  const base = total / BigInt(list.length);
  const remainder = total - base * BigInt(list.length);
  return list.map((address, i) => {
    const stroops = i === 0 ? base + remainder : base;
    return { address, stroops, amount: fromStroops(stroops) };
  });
}

/** Parse "CODE:ISSUER" into { code, issuer }, or null for native XLM. */
export function parseAsset(spec) {
  if (!spec || spec === "XLM" || spec === "native") return null;
  const m = /^([A-Za-z0-9]{1,12}):(G[A-Z2-7]{55})$/.exec(String(spec).trim());
  if (!m) throw new Error(`asset must be XLM or CODE:ISSUER, got "${spec}"`);
  return { code: m[1].toUpperCase(), issuer: m[2] };
}
