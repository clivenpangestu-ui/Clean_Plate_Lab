import test from "node:test";
import assert from "node:assert/strict";
import { quoteOrder, christmas, campaignActive } from "../src/lib/christmas.js";
import { buildSimplifiedWhatsAppOrderMessage } from "../src/lib/order.js";

test("campaign uses inclusive Makassar order dates and supports open-ended start", () => {
  const settings = { ...christmas, startDate: "2026-12-20", endDate: "2026-12-25" };
  assert.equal(campaignActive(Date.now(), { ...christmas, startDate: null, endDate: null }), false);
  assert.equal(campaignActive(Date.parse("2026-12-17T15:59:59.999Z")), false);
  assert.equal(campaignActive(Date.parse("2026-12-17T16:00:00Z")), true);
  assert.equal(campaignActive(Date.now()), true);
  for (const [instant, active] of [
    ["2026-12-19T15:59:59.999Z", false], ["2026-12-19T16:00:00Z", true],
    ["2026-12-25T15:59:59.999Z", true], ["2026-12-25T16:00:00Z", false],
  ]) assert.equal(campaignActive(Date.parse(instant), settings), active);
});

test("quotes apply one whole-rupiah discount at threshold and cap", () => {
  for (const [subtotal, discount] of [[0,0], [149999,0], [150000,15000], [180005,18001], [300000,30000], [420000,30000]]) {
    const quote = quoteOrder(subtotal, true);
    assert.equal(quote.discount, discount);
    assert.equal(quote.total, subtotal - discount);
    assert.deepEqual(quoteOrder(quote.subtotal, true), quote);
    assert.equal(quoteOrder(subtotal, false).total, subtotal);
  }
});

test("order handoff itemizes the original price, one deduction, and the quoted total", () => {
  const pricing = quoteOrder(160000, true);
  const message = buildSimplifiedWhatsAppOrderMessage({ totalBoxes: 4, pricing });
  assert.match(message, /× 4 box = Rp160.000/);
  assert.equal(message.match(/Season of Giving/g).length, 1);
  assert.match(message, /Season of Giving: -Rp16.000/);
  assert.match(message, /TOTAL: Rp144.000/);
});
