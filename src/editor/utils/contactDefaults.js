// Shared defaults for newly created contacts — ContactList's "New contact"
// dialog and conversation import must stay in lockstep so an auto-created
// contact looks the same as one the author added by hand.

/** Prefill color in ContactList's create dialog / import auto-create. */
export const DEFAULT_NEW_CONTACT_COLOR = '#4c8bf5'

/**
 * Fallback swatch when a contact has no `color` set (ContactForm /
 * ContactList / ThreadForm identity dots). Not the create-dialog default —
 * that's DEFAULT_NEW_CONTACT_COLOR above.
 */
export const FALLBACK_CONTACT_COLOR = '#999999'

/**
 * Build the minimal contact record the editor persists to contacts.js.
 * No avatar / socialAvatar — same as ContactList.createContact (authors
 * attach images later via ContactForm).
 */
export function buildNewContact({ id, name, color = DEFAULT_NEW_CONTACT_COLOR }) {
  return {
    id,
    name: (name && String(name).trim()) || id,
    color: color || FALLBACK_CONTACT_COLOR,
  }
}
