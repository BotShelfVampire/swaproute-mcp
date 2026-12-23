import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Transaction } from "@mysten/sui/transactions";
import { checkCetusKind } from "../src/guard/sui.js";

const DIR = new URL("./fixtures/", import.meta.url);
const load = (f) => JSON.parse(fs.readFileSync(new URL(f + ".json", DIR), "utf8"));
const A = load("sui_cetus_merge_owned");
const B = load("sui_cetus_transfer_or_destroy");
const exp = (j) => ({ user: j.sender, amountRaw: j.best.amountInRaw, fromToken: j.from.address, toToken: j.to.address, feeRecipient: j.feeRecipient });
const kindOf = (j) => j.unsignedSwap.transaction.transactionKindBase64;
async function tamper(j, fn) {
  const s = JSON.parse(Transaction.fromKind(kindOf(j)).serialize());
  fn(s);
  const tx2 = Transaction.from(JSON.stringify(s));
  const k = Buffer.from(await tx2.build({ onlyTransactionKind: true })).toString("base64");
  assert.notEqual(k, kindOf(j), "tamper changed the bytes");
  return k;
}
const ref = (index) => ({ kind: "Input", index, type: "object" });
const pureIn = (s, bytes) => { s.inputs.push({ kind: "Input", index: s.inputs.length, value: { Pure: Array.from(bytes) }, type: "pure" }); return s.inputs.length - 1; };

test("Sui: legitimate Cetus swaps pass (merge to owned coin, and transfer_or_destroy_coin)", async () => {
  const a = await checkCetusKind(kindOf(A), exp(A));
  assert.equal(a.ok, true, JSON.stringify(a));
  assert.equal(a.simulated, true, "read-only simulation ran");
  const b = await checkCetusKind(kindOf(B), exp(B));
  assert.equal(b.ok, true, JSON.stringify(b));
});

test("Sui: adapter call to an unpinned package is refused", async () => {
  const k = await tamper(A, (s) => { s.transactions[2].target = "0x" + "13".repeat(32) + "::aftermath::swap"; });
  const r = await checkCetusKind(k, exp(A));
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.match(r.why, /unknown-package/);
});

test("Sui: MergeCoins into an object not owned by the user is refused", async () => {
  const k = await tamper(A, (s) => { s.transactions[5].destination = ref(17); });
  const r = await checkCetusKind(k, exp(A));
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.match(r.why, /merge-destination/);
});

test("Sui: the user's own MergeCoins is refused when the connected user is someone else", async () => {
  const r = await checkCetusKind(kindOf(A), { ...exp(A), user: "0x" + "42".repeat(32) });
  assert.equal(r.ok, false, JSON.stringify(r));
});

test("Sui: output transferred to another recipient is refused", async () => {
  const k = await tamper(B, (s) => {
    const to = pureIn(s, Buffer.from("42".repeat(32), "hex"));
    s.transactions[5] = { kind: "TransferObjects", objects: [{ kind: "Result", index: 4 }], address: { kind: "Input", index: to, type: "pure" } };
  });
  const r = await checkCetusKind(k, exp(B));
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.match(r.why, /transfer-not-to-user/);
});

test("Sui: extra outflow beyond the entered amount is refused", async () => {
  const k = await tamper(A, (s) => { s.transactions[0].amounts.push(s.transactions[0].amounts[0]); });
  const r = await checkCetusKind(k, exp(A));
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.match(r.why, /amount/);
});

test("Sui: extra SUI split from the gas coin and sent to another address is refused", async () => {
  const k = await tamper(A, (s) => {
    const to = pureIn(s, Buffer.from("42".repeat(32), "hex"));
    const amt = pureIn(s, Buffer.from("00e1f50500000000", "hex")); // 0.1 SUI
    s.transactions.push({ kind: "SplitCoins", coin: { kind: "GasCoin" }, amounts: [{ kind: "Input", index: amt, type: "pure" }] });
    s.transactions.push({ kind: "TransferObjects", objects: [{ kind: "NestedResult", index: s.transactions.length - 1, resultIndex: 0 }], address: { kind: "Input", index: to, type: "pure" } });
  });
  const r = await checkCetusKind(k, exp(A));
  assert.equal(r.ok, false, JSON.stringify(r));
});

test("Sui: router function that can move balances elsewhere is refused", async () => {
  const k = await tamper(B, (s) => { s.transactions[5].target = s.transactions[5].target.replace("transfer_or_destroy_coin", "transfer_balance"); });
  const r = await checkCetusKind(k, exp(B));
  assert.equal(r.ok, false, JSON.stringify(r));
});
