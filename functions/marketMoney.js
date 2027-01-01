"use strict";

function marketPurchaseTotal(listing, qty, fail) {
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > 100000
      || !Number.isSafeInteger(listing?.qty) || listing.qty < 1 || listing.qty > 100000
      || !Number.isSafeInteger(listing?.pricePerUnit) || listing.pricePerUnit < 1 || listing.pricePerUnit > 1000000000) {
    throw fail("failed-precondition", "This listing has invalid price or stock data.");
  }
  if (qty > listing.qty) {
    throw fail("failed-precondition", `Only ${Math.max(0, listing.qty)} left in stock.`);
  }
  const total = listing.pricePerUnit * qty;
  if (!Number.isSafeInteger(total)) throw fail("failed-precondition", "This listing total is too large.");
  return total;
}

module.exports = { marketPurchaseTotal };
