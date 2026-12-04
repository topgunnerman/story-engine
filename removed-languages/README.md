# Removed languages (download & delete)

This folder holds the non-English material removed when Stories Engine became **English-only**.

You can zip and download this folder, then delete it from the repo when you no longer need a restore archive.

## Layout

| Path | What it was |
| --- | --- |
| `game-chrome/<locale>/` | Shipped phone/game UI strings (`src/i18n/<locale>/`) |
| `editor-ui/<locale>.js` | Editor UI dictionaries (`src/editor/i18n/<locale>.js`) |
| `docs/` | French originals of docs rewritten in English |
| `hardcoded-sources/` | Pre-change snapshots of files that had French outside locale catalogs |
| `hardcoded-sources/comments/` | Snapshots before translating remaining French developer comments |
| `MANIFEST.json` | Locale list, original paths, restore notes |

## Removed locales

- `fr-FR` (was the default / source language)
- `es-ES`
- `de-DE`
- `it-IT`

**Kept:** `en-US` only (`src/i18n/en-US/`, `src/editor/i18n/en-US.js`).

## Restore (engine UI packs)

1. Copy `game-chrome/<locale>/` → `src/i18n/<locale>/`
2. Copy `editor-ui/<locale>.js` → `src/editor/i18n/<locale>.js`
3. Re-register imports in `src/i18n/index.js` and `src/editor/i18n/index.js`
4. Re-add the locale in `src/engine/i18n/locales.js` (`SUPPORTED_LOCALES` / default if needed)
5. Re-add the option in `src/editor/components/EditorLangSwitch.vue` if you want the editor language picker back

Author-project narrative translations live in each project’s own `i18n/` folder and were not exported here.
