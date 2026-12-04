# Stories Engine — feature overview

Editor + runtime for narrative games where the player experiences the story through a fake
smartphone (SMS, Instagram-style social, calls, gallery, settings, journal, custom apps),
exportable as a standalone Windows/macOS/Linux executable or Android APK.

This document used to be a long French inventory of every feature surface. The French original
is archived at `removed-languages/docs/features-overview.md`. For current English documentation,
prefer:

- [User guide](user-guide/README.md) — authoring, assets, translations, publishing
- [Architecture](architecture.md) — how the editor, engine, and build pipeline fit together
- [Creating custom apps](creating-custom-apps.md) — extending the phone with new native apps
- [UI/UX guidelines](ui-ux-guidelines.md) — phone chrome conventions

## Languages

Stories Engine ships **English only** for editor UI and game chrome (`en-US`). Authors can still
add narrative translation buckets in a project’s own `i18n/` folder for player-facing story text.
Removed locale packs (French, Spanish, German, Italian) live under `removed-languages/` at the
repo root.
