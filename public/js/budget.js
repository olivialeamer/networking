// All budget math lives here, in plain JavaScript. The AI never does any of it.
// Money is handled in whole cents to avoid rounding errors.

const cents = (n) => Math.round((Number(n) || 0) * 100);

// One line on the list costs its price (the price is for the whole quantity shown).
export function lineTotal(item) {
  return cents(item.price) / 100;
}

export function listTotal(items) {
  return items.reduce((sum, i) => sum + cents(i.price), 0) / 100;
}

export function remaining(budget, items) {
  return (cents(budget) - items.reduce((sum, i) => sum + cents(i.price), 0)) / 100;
}

export function totalServings(items) {
  return Math.round(items.reduce((sum, i) => sum + (Number(i.servings) || 0), 0) * 10) / 10;
}

// Price per serving for one item, or null if servings is unknown/zero.
export function perServing(item) {
  const s = Number(item.servings);
  return s > 0 ? Math.round((cents(item.price) / s)) / 100 : null;
}

// Whole list: total cost divided by total servings.
export function listPerServing(items) {
  const s = totalServings(items);
  return s > 0 ? Math.round(listTotal(items) * 100 / s) / 100 : null;
}

// 0–100 for the progress bar (capped at 100 when over budget).
export function percentUsed(budget, items) {
  const b = cents(budget);
  if (b <= 0) return 0;
  return Math.min(100, Math.round((items.reduce((sum, i) => sum + cents(i.price), 0) / b) * 100));
}

export function money(n) {
  const v = Number(n) || 0;
  const sign = v < 0 ? "-" : "";
  return `${sign}$${Math.abs(v).toFixed(2)}`;
}

// Total of items marked "got it" (in the cart).
export function cartTotal(items) {
  return items.filter((i) => i.got).reduce((sum, i) => sum + cents(i.price), 0) / 100;
}

// The AI's original estimate for the list, before any edits.
export function estimateTotal(items) {
  return items.reduce((sum, i) => sum + cents(i.estPrice), 0) / 100;
}

// Receipt check: how far the real receipt was from the estimate.
// Returns { diff, pct } where diff = actual - estimate (positive = spent more).
export function receiptDiff(estimate, actual) {
  const diff = (cents(actual) - cents(estimate)) / 100;
  const pct = cents(estimate) > 0 ? Math.round((diff / estimate) * 1000) / 10 : null;
  return { diff, pct };
}

// When quantity changes, keep the same price per unit and servings per unit.
export function rescale(item, newQty) {
  const oldQty = Number(item.quantity) > 0 ? Number(item.quantity) : 1;
  const ratio = newQty / oldQty;
  return {
    ...item,
    quantity: newQty,
    price: Math.round(cents(item.price) * ratio) / 100,
    estPrice: Math.round(cents(item.estPrice) * ratio) / 100,
    servings: Math.round((Number(item.servings) || 0) * ratio * 10) / 10,
  };
}
