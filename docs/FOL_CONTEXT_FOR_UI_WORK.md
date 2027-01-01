# Forge of Legends (FOL): project context for future UI work

Use this document as product and engineering context when planning or implementing Forge of Legends interface changes. It describes the project as it exists in the checked-out code plus the owner's future visual direction. Treat those as separate: a requested idea is not automatically an implemented feature. Inspect the current code before changing behavior.

## Product in brief

Forge of Legends is a browser-based, multiplayer fantasy role-playing game. Players create a character, travel across a fantasy world, role-play with other players, fight monsters and bosses, progress through levels/ranks/ascension, gather and craft, trade, join social groups, interact with deities and factions, and develop companions. The owner built much of it quickly and is now working through a mechanics-first reliability and backend audit before a larger visual overhaul.

The game's active player-versus-player duels happen inside the existing location/global RP chat flow. Keep that chat-based duel experience. Do not resurrect or add a separate legacy PvP list/arena as the primary duel system. The owner wants the chat duel flow made reliable and later wants its battle presentation improved.

## Current app shape (verify before editing)

- Static browser frontend: HTML, CSS, and ES modules; the project does not have a frontend `package.json` at the root.
- Firebase Authentication, Cloud Firestore, and Firebase Storage are used by the web client.
- Firebase Cloud Functions use Node.js 24 (`functions/package.json`) and Firebase Admin SDK. Firestore rules and composite indexes live under `firebase/`.
- Firebase project configuration points to project `inkcraftrp`. Never copy credentials or API keys into design docs or prompts.
- Main player flow: `index.html` → `html/auth.html` → `html/create-character.html` → `html/dashboard.html`. Deity-role users use `html/deity-dashboard.html`.
- `js/dashboard.js` remains the main player application coordinator, but substantial systems are split into modules. Existing modules include `map.js`, `trade.js`, `market.js`, `quests.js`, `characterProfile.js`, `partyActions.js`, `partyUI.js`, `pub.js`, battle/raid modules, and others. `js/deity-dashboard.js` coordinates deity tools and deity-facing chat.
- The README is older than the app. Use current HTML, JS, Firebase config, Functions, rules, and tests as the source of truth.

## Existing player-facing areas

The dashboard navigation and code contain: overview/home, character, inventory/equipment, world map/travel, world development, RP chat, activity, quests, battle/skills, profession/gathering, crafting, shrine/deity interaction, player market, faction, companion, and pub. Group/guild and raid/party features connect several of these systems. The precise behavior and access rules differ by feature, so inspect the live implementation before proposing a redesign.

Important established mechanics and relationships:

- Character state includes progression, stats/vitals, inventory, equipment, location, faction/guild/party relationships, profession, and companion data.
- Progression includes levels, XP, class/rank, skills, and ascension. Preserve the existing game rules and thresholds unless the task explicitly calls for a mechanics change.
- Combat includes regular encounters, auto-battle, skills/melee/defense, consumables, and boss/party raids. Players are expected to be able to use potions during battle when the game permits it; server-authoritative vitals/recovery work must not remove that intended in-battle use.
- The active RP chat includes location chat and global chat, NPCs, presence, mentions/replies, trade cards, and chat-based duels. Chat is realtime and should remain so.
- Trading, player-market listings, pub games, quest rewards, professions, crafting, faction/deity progression, and raids can affect player resources or progression. Changes to valuable state should use trusted server-side Cloud Functions and transactions rather than trusting client-supplied totals.

## Backend and release expectations

- Use Cloud Functions for sensitive currency, item, progression, combat, reward, relationship, and other authoritative writes. Check rules and tests when touching these paths.
- The owner pushes frontend changes to GitHub themselves. Firebase Functions and Firestore rules/indexes may also need deployment; tell the owner plainly when a change needs a coordinated release and give the exact command only when appropriate.
- Changes that require a new frontend and matching Function/rules behavior should be released together. Avoid deploying a backend/rules change by itself if old clients could still be open. The owner has said no players are currently active during this repair period, but still explain any release dependencies.
- Do not deploy, push to GitHub, or change production data unless the owner explicitly directs it. An earlier public-character-profile migration in this working tree has required a deity-run backfill before player use; check its current status before any deployment plan.
- The working tree has accumulated many uncommitted audit changes. Do not discard or overwrite them. Check `git status` and focused diffs before edits, and avoid repeating completed audit items.

## Owner's future UI and creative direction

The owner wants the mechanics/reliability audit completed first, then a substantial UI overhaul. These are design goals, not necessarily existing assets or features.

### Characters and guidance

- Improve character creation with more atmosphere, backgrounds, animation, and interactive presentation.
- Introduce an elven witch as a fantasy guide for new players. She is old but looks middle-aged, has ordinary/non-blue skin, and remains in selected locations. The owner thinks Enny's voice may suit her. Keep her clearly non-human and witch-like without turning her into a generic human tutorial pop-up.
- A knightly character/mascot can appear in the battle area.
- The owner also described two pub women who draw players toward the pubs and tease them about trying games with their husbands. There are two husband names: Rowan and Rawon. Clarify the exact pub-character identities and voice before implementing; the elven witch is the separately stated world guide.

### Sound and music

The owner is interested in sound design for general ambience and major actions: boss themes and monster cues, crafting, deity/faction identity, gathering/professions, quest completion, notifications, companions, melee/skills, battles, and world development. Pub music should vary by region where feasible, with Rowan's music as the base and regional/game variations. Keep audio optional and design for quick startup: lazy-load or fetch audio only when needed, cache appropriately, provide mute/volume controls, and avoid blocking gameplay rendering. No final audio assets or licensing decisions are supplied yet.

### World, travel, combat and economy presentation

- Make the world map larger, more interactive, and easier to move through. Consider a short-distance trekking animation and horse/riding travel for longer journeys, while preserving actual travel rules and loading performance.
- Add stronger background art, transitions, and purposeful animation across the world.
- Improve the chat-duel presentation so the existing chat-based duel can clearly show the arena, combatants, actions, skills, melee, defense, and battle state without moving duels to a separate PvP system.
- Give trading and the player market a polished market-style interface while keeping trade and listing mechanics secure and understandable.
- Decide NPC roles from actual gameplay needs (guides, vendors, quest-givers, local flavor, opponents) before expanding the NPC roster.
- Provide an authorized player/staff directory or dashboard to look up player IDs, names, stats, and related account data without browsing Firestore manually. Define access levels and privacy carefully; do not expose private account data to ordinary players.

### Updating the installed/downloadable app

The owner wants a downloadable app experience similar to Odd Hours, including a clear hard-refresh/update moment. A possible in-world message is: “Use this runestone to propel into an updated world.” Treat the runestone as a themed update/reload prompt; do not make players lose progress or imply it is a game item that changes account state. First confirm the current deployment/install format and service-worker setup before choosing a technical implementation.

## Collaboration guidance for a future UI assistant

1. Start from the actual current code and current project instructions; this document is context, not a substitute for code inspection.
2. Keep the current goal mechanics-first until the owner says the audit is complete. Avoid opportunistic visual rewrites during security or data-integrity fixes.
3. Preserve location/global chat, chat duels, and the linked game systems. Ask before replacing established mechanics or deleting an active flow.
4. Separate product/design proposals from implemented facts. Offer a staged plan that can be reviewed feature by feature.
5. Keep the UI responsive on mobile and desktop, and avoid large assets or eager audio downloads that slow first load. Use loading/error/empty states for Firestore-backed screens.
6. Protect player data and authoritative state. A convenience dashboard must not expose private profiles, auth data, or administrative capabilities to unauthorized users.
7. Run the repository's relevant checks after code changes. Current backend unit suite is run from `functions/` with `node --test test/*.test.js`; the repository also has browser and emulator integration scripts. Check their current setup and report actual results, including environment failures.
8. Before implementing a large UI feature, identify which current modules, Firestore collections, Cloud Functions, rules, and tests it touches, then keep the change scoped and compatible with the existing architecture.

## Current engineering work note

The ongoing audit has already addressed multiple separate backend integrity issues in the current working tree over prior work. Recent areas include server-owned player vitals/recovery, money/reward validation, relationship/profile handling, and raid/party protections. The current active audit pass is reviewing untrusted chat content in player and deity dashboards because Firestore chat messages can contain user-controlled fields. Check the latest diff and test results for exact status; do not describe unverified work as complete or deployed.
