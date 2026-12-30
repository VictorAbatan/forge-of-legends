'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { allowedSkills, createMonster, resolveTurn } = require('../battleEngine');
const { ZONE_GRADE } = require('../rewardTables');

const hero = {
  charClass:'Warrior', rank:'Wanderer', level:1, hpMax:100, manaMax:50,
  hp:100, mana:50, stats:{ str:10, int:10, def:10, dex:10 }, inventory:[],
};
const monster = { name:'Training beast', grade:'E', hp:100, maxHp:100, atk:10, def:10, dex:5 };
const activeBattle = { grade:'E', status:'active', turn:1, playerHp:100, playerMana:50, monster };

test('server monster generation keeps HP and max HP consistent', () => {
  const result = createMonster({ grade:'E', rng:() => 0 });
  assert.equal(result.hp, 80);
  assert.equal(result.maxHp, 80);
});

test('server zone grades match the grade configured on every dashboard zone card', () => {
  const html = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../../html/dashboard.html'), 'utf8');
  const cards = [...html.matchAll(/data-grade="([A-S])" data-zone="([^"]+)"/g)];
  assert.ok(cards.length > 0);
  for (const [, grade, zone] of cards) assert.equal(ZONE_GRADE[zone], grade, zone);
  assert.equal(Object.keys(ZONE_GRADE).length, cards.length);
});

test('rank and class gate server-side skills', () => {
  assert.deepEqual([...allowedSkills(hero)], ['Cleave','Battle Cry']);
  assert.throws(() => resolveTurn({ char:hero, battle:activeBattle, action:'skill', skillName:'Titan Breaker' }), /not unlocked/);
  assert.throws(() => resolveTurn({ char:hero, battle:activeBattle, action:'skill', skillName:'Arcane Bolt' }), /not unlocked/);
});

test('server validates selected stance skills against class and rank', () => {
  const configured = { ...hero, stances:[{ name:'Starter', skills:['Cleave','War Stomp','Arcane Bolt'] }] };
  assert.deepEqual([...allowedSkills(configured, 0)], ['Cleave']);
  assert.throws(() => resolveTurn({ char:configured, battle:activeBattle, action:'skill', skillName:'War Stomp', stanceIndex:0 }), /not unlocked/);
  const follower = { ...configured, rank:'Follower' };
  assert.equal(allowedSkills(follower, 0).has('War Stomp'), true);
  assert.equal(allowedSkills(follower, 0).has('Arcane Bolt'), false);
});

test('server turn resolves melee and monster response from stored state', () => {
  const result = resolveTurn({ char:hero, battle:activeBattle, action:'melee', rng:() => 0.99 });
  assert.equal(result.status, 'ongoing');
  assert.equal(result.monster.hp, 92);
  assert.equal(result.hp, 93);
  assert.equal(result.battle.turn, 2);
});

test('server turn applies a permitted skill and consumes its mana', () => {
  const result = resolveTurn({ char:hero, battle:activeBattle, action:'skill', skillName:'Battle Cry', rng:() => 0.99 });
  assert.equal(result.status, 'ongoing');
  assert.equal(result.mana, 40);
  assert.equal(result.battle.buff_str, 0.2);
});

