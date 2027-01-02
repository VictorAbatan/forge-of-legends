# Forge of Legends audio credits

All runtime audio is hosted locally under `assets/audio/`. The supplied full archives remain on the developer's machine; only the selected runtime tracks, OGG effects, ambience OGG files, and source license/README files were imported.

## Music

### A Heroic Journey — cattus

- Source: included user-supplied `A Heroic Journey - Free Orchestral RPG Music Pack (+ Stems).zip`; the pack README and license are preserved in `licenses/A-Heroic-Journey-README_LICENSE.txt`.
- License from included README: royalty-free for free and commercial projects; editing and looping are allowed; don't resell/redistribute the tracks as standalone assets or claim authorship. Attribution is appreciated, not required. Credit: “Music by cattus” or “Original Soundtrack: A Heroic Journey by cattus.”
- Imported full mixes: main theme, town theme, exploration theme, dungeon theme, normal battle theme, boss battle theme, emotional theme. Imported short cues: defeat and level-up/quest-complete.
- The separated stems were not imported.

### Daydream of a Deity — Fablefly Music

- Source: [Fablefly Music's track page](https://fablefly-music.itch.io/daydream-of-a-deity); the user-supplied MP3 is `music/daydream_of_a deityMP3.mp3`.
- License: Creative Commons Attribution 4.0 International (CC BY 4.0); attribution is required. Suggested credit: “Daydream of a Deity” by Fablefly Music, used under CC BY 4.0.
- Assigned to deity encounters. It is not used as ordinary battle music.

### Medieval city/tavern ambient — DeusLower

- Source: [Pixabay track page](https://pixabay.com/music/folk-medieval-citytavern-ambient-235876/); the user-supplied MP3 is `music/deuslower-medieval-citytavern-ambient-235876.mp3`.
- License: Pixabay Content License. The track page identifies the author as DeusLower and permits free use. Credit is included here as a courtesy.
- Assigned to the two pub interiors.

## Environmental ambience

### Fantasy & Nature Ambience Loops — REEBOO Labs

- Source: included user-supplied `Fantasy_Nature_Ambience_Loops_Free_Sample_v1.0.2.zip`; source README and license are preserved in `licenses/Fantasy-Nature-README.txt` and `licenses/Fantasy-Nature-LICENSE.txt`.
- License from included file: royalty-free for commercial and non-commercial games, apps, videos, and projects, including edits/layers/loops; attribution appreciated, not required; don't redistribute as-is.
- Imported OGG files: `forest_day`, `cave_drips`, `thunderstorm`, and the one-shot `wind_gust`. The three loops are described as seamless in the included README.

## Sound effects

### Fantasy RPG Sound Effects (102) and Vol. 2 (100) — SdavGha

- Sources: the two user-supplied ZIP archives and their included license files, copied to `licenses/Fantasy-RPG-SFX-Vol1-LICENSE.txt` and `licenses/Fantasy-RPG-SFX-Vol2-LICENSE.txt`.
- License terms from the included files: free for commercial and non-commercial projects, editable, no attribution required; don't redistribute the audio files as a pack or use them to train AI/ML models.
- Both included licenses disclose that the effects were generated with Stable Audio Open Small. The project's selected OGG effects are grouped by pack and source category under `sfx/vol1/` and `sfx/vol2/`.

## Runtime assignments

| Game state or action | Audio |
| --- | --- |
| Dashboard overview | A Heroic Journey main theme |
| Town/capital/kingdom location | Main theme (shared with Overview) |
| Other exploration and active travel | Exploration theme |
| Forest, woodland, meadow | Exploration theme + forest day ambience |
| Cave, mine, cavern, dungeon-like or named sacred ruin | Dungeon theme + cave drips |
| Location explicitly named for rain/storm | Location music + thunderstorm ambience |
| Ordinary manual or auto battle | Normal battle theme; combat SFX follow battle log events |
| Boss raid | Boss battle theme; boss log events use combat/creature SFX |
| Deity encounter | Daydream of a Deity |
| The Frosty Flagon / The Sunken Cask | Medieval city/tavern ambient |
| Level-up, quest completion, defeat | Included short music cues / mapped gameplay effects |

The emotional theme is bundled but not assigned yet because the current dashboard has no distinct emotional-scene event to target. The free nature sample provides no night, cold-region, or village-specific loops; no track is presented as filling those missing sound categories.
