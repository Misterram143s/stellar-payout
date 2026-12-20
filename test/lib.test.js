import { test } from "node:test";
import assert from "node:assert/strict";
import {
  splitEvenly,
  parseAsset,
  toStroops,
  fromStroops,
  parseRecipients,
  mergeDuplicates,
  totalStroops,
  checkAffordability,
  summarize,
} from "../src/lib.js";

test("toStroops handles whole, decimal and 7dp values", () => {
  assert.equal(toStroops("1"), 10_000_000n);
  assert.equal(toStroops("0.0000001"), 1n);
  assert.equal(toStroops("1.5"), 15_000_000n);
  assert.equal(toStroops(2), 20_000_000n);
});

test("toStroops rejects bad input", () => {
  assert.throws(() => toStroops("1.12345678"), /invalid/);
  assert.throws(() => toStroops("-1"), /invalid/);
  assert.throws(() => toStroops("abc"), /invalid/);
});

test("fromStroops trims trailing zeros", () => {
  assert.equal(fromStroops(10_000_000n), "1");
  assert.equal(fromStroops(15_000_000n), "1.5");
  assert.equal(fromStroops(1n), "0.0000001");
});

test("parseRecipients accepts CSV with comments and blank lines", () => {
  const { recipients, errors } = parseRecipients("# mods\nGAAA,1\n\nGBBB,0.5\n");
  assert.deepEqual(errors, []);
  assert.equal(recipients.length, 2);
  assert.equal(recipients[1].amount, "0.5");
});

test("parseRecipients reports per-row problems", () => {
  const { errors } = parseRecipients("GAAA\nGBBB,0\nGCCC,-2\nGDDD,1.12345678");
  assert.equal(errors.length, 4);
  assert.match(errors[0], /missing amount/);
  assert.match(errors[1], /above zero/);
});

test("duplicate addresses are merged into one payment", () => {
  const { recipients } = parseRecipients("GAAA,1\nGBBB,1\nGAAA,0.5");
  const merged = mergeDuplicates(recipients);
  assert.equal(merged.recipients.length, 2);
  assert.equal(merged.mergedCount, 1);
  assert.equal(merged.recipients.find((r) => r.address === "GAAA").amount, "1.5");
});

test("totals add up", () => {
  const { recipients } = parseRecipients("GAAA,1.25\nGBBB,0.75");
  assert.equal(fromStroops(totalStroops(recipients)), "2");
});

test("affordability keeps the minimum reserve", () => {
  const { recipients } = parseRecipients("GAAA,9");
  assert.equal(checkAffordability({ balanceXlm: "10", recipients }).ok, true);
  const tight = checkAffordability({ balanceXlm: "9.5", recipients });
  assert.equal(tight.ok, false);
  assert.equal(fromStroops(tight.shortfall), "0.5");
});

test("summarize gives count, total and largest", () => {
  const { recipients } = parseRecipients("GAAA,1\nGBBB,3");
  assert.deepEqual(summarize(recipients), { count: 2, totalXlm: "4", largest: "GBBB" });
});

test("splitEvenly divides a total and keeps the exact sum", () => {
  const rows = splitEvenly(["A", "B", "C"], "10");
  assert.equal(rows.length, 3);
  assert.equal(rows.reduce((a, b) => a + b.stroops, 0n), toStroops("10"));
  assert.equal(rows[0].amount, "3.3333334");
});

test("splitEvenly rejects bad input", () => {
  assert.throws(() => splitEvenly([], "1"), /at least one/);
  assert.throws(() => splitEvenly(["A"], "0"), /above zero/);
});

test("parseAsset understands XLM and CODE:ISSUER", () => {
  assert.equal(parseAsset("XLM"), null);
  const a = parseAsset("USDC:GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF");
  assert.deepEqual(a, { code: "USDC", issuer: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF" });
  assert.throws(() => parseAsset("USDC"), /CODE:ISSUER/);
});
