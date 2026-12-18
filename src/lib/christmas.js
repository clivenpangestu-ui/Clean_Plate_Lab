// Inclusive order dates in Makassar (WITA). Leave endDate null until the closing date is confirmed.
export const christmas = {
  id: "season-of-giving-2026",
  name: "Season of Giving",
  percent: 10,
  popupIntervalHours: 1,
  minimum: 150000,
  cap: 30000,
  startDate: "2026-12-18",
  endDate: null,
};

export function campaignActive(now = Date.now(), campaign = christmas) {
  // Show the proposed offer in local development while its dates are pending.
  if (import.meta.env?.DEV && !campaign.startDate && !campaign.endDate) return true;
  if (!campaign.startDate) return false;
  const start = Date.parse(campaign.startDate + "T00:00:00+08:00");
  if (!campaign.endDate) return now >= start;
  const end = Date.parse(campaign.endDate + "T23:59:59.999+08:00");
  return now >= start && now <= end;
}

export function quoteOrder(subtotal, active, campaign = christmas) {
  const discount = active && subtotal >= campaign.minimum
    ? Math.min(subtotal, campaign.cap, Math.round(subtotal * campaign.percent / 100))
    : 0;
  return {
    subtotal, discount, total: subtotal - discount,
    campaignId: discount ? campaign.id : null,
    campaignName: discount ? campaign.name : null,
  };
}
