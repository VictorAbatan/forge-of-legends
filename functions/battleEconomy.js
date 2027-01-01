"use strict";

function payFleeFee(balance, fee) {
  const gold = Math.max(0, Math.floor(Number(balance) || 0));
  const cost = Math.max(0, Math.floor(Number(fee) || 0));
  const paid = Math.min(gold, cost);
  return { gold: gold - paid, paid };
}

module.exports = { payFleeFee };
