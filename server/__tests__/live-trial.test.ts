import { test } from "node:test";
import assert from "node:assert/strict";
import { hardwareFrom, isDisposableEmail, normalizeEmail, trialMarks } from "../live-trial";

const A = "a".repeat(64);
const B = "b".repeat(64);

test("gmail dots and +tags are one mailbox", () => {
  assert.equal(normalizeEmail("Mar.Ko+flow1@Gmail.com"), "marko@gmail.com");
  assert.equal(normalizeEmail("marko@googlemail.com"), "marko@gmail.com");
  assert.equal(normalizeEmail("mar.ko+x@studio.rs"), "mar.ko@studio.rs"); // dots matter outside gmail
});

test("disposable domains and their subdomains", () => {
  assert.ok(isDisposableEmail("x@mailinator.com"));
  assert.ok(isDisposableEmail("x@abc.mailinator.com"));
  assert.ok(!isDisposableEmail("x@gmail.com"));
  assert.ok(!isDisposableEmail("x@notmailinator.com"));
});

test("hardware header keeps only valid, unique hashes", () => {
  assert.deepEqual(hardwareFrom(`${A}, ${B},${A},nope`), [A, B]);
  assert.deepEqual(hardwareFrom(undefined), []);
  assert.equal(hardwareFrom(Array(10).fill(0).map((_, i) => String(i).repeat(64)).join(",")).length, 4);
});

test("marks: device unprefixed, hardware and email prefixed, email normalised", () => {
  const m1 = trialMarks(A, [B], "Mar.Ko+1@gmail.com");
  const m2 = trialMarks("c".repeat(64), [], "marko@gmail.com");
  assert.equal(m1[0], A);
  assert.equal(m1[1], "hw:" + B);
  assert.ok(m1[2]!.startsWith("em:"));
  assert.equal(m1[2], m2[1]); // same mailbox -> same mark
});
