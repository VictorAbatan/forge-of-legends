# FOL release checklist

## Pending release

The current working tree contains accumulated frontend, Cloud Functions, Firestore rules and index changes. Include the new untracked JavaScript and test files in the commit. Nothing in this checklist has been deployed by the assistant.

## Before release

1. Review `git status --short` and `git diff --stat`. Include the new files when staging the release.
2. Keep players out during the coordinated release and profile migration.
3. Run `node --test --test-reporter=dot test/*.test.js` from `functions/`.
4. Run `node functions/test/browser/smoke.cjs` from the project root. This uses local Firebase stubs. Live multiplayer behavior still needs a real session check.

## Publish

1. Push the frontend changes through the usual GitHub workflow.
2. Deploy the matching Firebase components from the project root with `firebase deploy --only functions,firestore --project inkcraftrp`.
3. Wait for the deployment and any required indexes to finish building.
4. Before reopening the game, sign in with the authorized deity account on the player dashboard and run `await window.backfillPublicCharacterProfiles()` in the browser console. This processes existing character profiles in pages. Wait for the returned processed count. If interrupted, the operation can be run again.
5. Open a fresh session and check character loading, chat, a duel, a trade and a battle potion before reopening access.

## Verification status

The latest local run passed 111 unit tests, dashboard Chrome smoke checks and deity pagination checks. The duel browser check covers static card rendering. A complete live NPC duel and production loading times remain unverified. The earlier Firestore emulator assertions passed, although the Firebase CLI reported a local update-config error at shutdown.

If a deployment fails, keep the game paused and record the failed component before retrying. Avoid reopening with a mixture of frontend and backend versions.
