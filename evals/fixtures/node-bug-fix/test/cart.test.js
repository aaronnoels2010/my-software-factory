import test from "node:test";
import assert from "node:assert/strict";
import { totalCents, formatTotal } from "../src/cart.js";

test("totalCents multiplies each line by quantity", () => {
  assert.equal(totalCents([{ priceCents: 250, quantity: 2 }, { priceCents: 100, quantity: 1 }]), 600);
});

test("formatTotal renders cents as dollars", () => {
  assert.equal(formatTotal([{ priceCents: 250, quantity: 2 }]), "$5.00");
});
