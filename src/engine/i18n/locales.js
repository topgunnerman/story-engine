// Single source of truth for which languages the app supports — consumed by
// the setup wizard's language step and the settings language picker, so
// adding a language later means adding one entry here, nothing else.
//
// Stories Engine ships English-only. Other locale packs were moved to
// removed-languages/ at the repo root (downloadable restore archive).
export const SUPPORTED_LOCALES = [{ code: 'en-US', label: 'English' }]

export const DEFAULT_LOCALE = 'en-US'
