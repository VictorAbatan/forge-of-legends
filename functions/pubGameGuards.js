"use strict";

function isSoloHostTable(game) {
  const players = Array.isArray(game?.players) ? game.players : [];
  return (game?.status === "open" || game?.status === "lobby")
    && players.length === 1
    && !!game.hostUid
    && players[0]?.uid === game.hostUid;
}

function isSupportedPubGame(gameType) {
  return gameType === "tavern-dice" || gameType === "highest-roll";
}

function isValidD20Pick(pick) {
  return Number.isInteger(pick) && pick >= 1 && pick <= 20;
}

function isSafeGoldStake(amount, maxMultiplier = 1) {
  return Number.isSafeInteger(amount) && amount > 0
    && Number.isSafeInteger(maxMultiplier) && maxMultiplier > 0
    && Number.isSafeInteger(amount * maxMultiplier);
}

function readOpenPubTable(tx, pubGames, gameType, pubLocation, status = "open") {
  const query = pubGames
    .where("gameType", "==", gameType)
    .where("status", "==", status)
    .where("pubLocation", "==", pubLocation)
    .limit(1);
  return tx.get(query);
}

module.exports = { isSoloHostTable, isSupportedPubGame, isValidD20Pick, isSafeGoldStake, readOpenPubTable };
