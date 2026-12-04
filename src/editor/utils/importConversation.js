// Paste/import a plain-text conversation into timeline entries.
//
// Supported line shapes (blank lines + === separators ignored):
//   Ally: hey
//   Player: hi
//   1  Ally:    hey   (leading index, as in demo scripts)
//
// Mode `sms` → message + choice (SMS). Mode `dm` → dm + choice (Pixly thread).
// Unknown speakers become new contacts (see ensureImportContacts).

import { slugify } from '@/editor/utils/chapterId'
import { buildNewContact, DEFAULT_NEW_CONTACT_COLOR } from '@/editor/utils/contactDefaults'

const LINE_RE = /^(?:\d+[.)]?\s+)?([^:]+?)\s*:\s*(.+)$/
const META_SPEAKERS = new Set([
  'contacts',
  'contact',
  'layout',
  'project',
  'chapter',
  'note',
  'notes',
  'format',
  'script',
])

const PLAYER_ALIASES = new Set(['me', 'player', 'you'])

export function isPlayerSpeaker(speaker) {
  return PLAYER_ALIASES.has(String(speaker || '').trim().toLowerCase())
}

/**
 * Parse transcript text into { speaker, text } rows. Non-message lines
 * (separators, headers without a body after `:`) are skipped.
 */
export function parseConversationText(raw) {
  if (!raw || typeof raw !== 'string') return []
  const out = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    if (/^[=_\-#*]{3,}/.test(trimmed)) continue
    const m = trimmed.match(LINE_RE)
    if (!m) continue
    const speaker = m[1].trim()
    const text = m[2].trim()
    if (!speaker || !text) continue
    if (META_SPEAKERS.has(speaker.toLowerCase())) continue
    out.push({ speaker, text })
  }
  return out
}

export function findExistingContact(contacts, speaker) {
  const raw = String(speaker || '').trim()
  if (!raw) return null
  const lower = raw.toLowerCase()
  const byId = contacts.find((c) => c.id === raw || c.id === lower)
  if (byId) return byId
  return contacts.find((c) => (c.name || '').toLowerCase() === lower) || null
}

export function allocateContactId(contacts, name) {
  const base = slugify(name) || 'contact'
  const existing = new Set((contacts || []).map((c) => c.id))
  if (!existing.has(base)) return base
  let n = 2
  while (existing.has(`${base}-${n}`)) n++
  return `${base}-${n}`
}

/**
 * Resolve a speaker label to a contact id, creating a contact when missing.
 * Mutates `contacts` in place (same array the project holds) so subsequent
 * lines see the new id. Returns { id, created }.
 */
export function ensureImportContact(contacts, speaker, { color = DEFAULT_NEW_CONTACT_COLOR } = {}) {
  if (isPlayerSpeaker(speaker)) return { id: 'me', created: false }
  const existing = findExistingContact(contacts, speaker)
  if (existing) return { id: existing.id, created: false }
  const name = String(speaker).trim()
  const id = allocateContactId(contacts, name)
  const contact = buildNewContact({ id, name, color })
  contacts.push(contact)
  return { id, created: true, contact }
}

/**
 * Turn pasted text into timeline entries + any newly created contacts.
 *
 * @param {object} opts
 * @param {string} opts.text
 * @param {'sms'|'dm'} opts.mode
 * @param {object[]} opts.contacts — live project.contacts array (mutated if creates)
 * @returns {{ entries: object[], createdContacts: object[], partnerId: string|null, error: string|null }}
 */
export function importConversation({ text, mode = 'sms', contacts }) {
  const lines = parseConversationText(text)
  if (!lines.length) {
    return { entries: [], createdContacts: [], partnerId: null, error: 'empty' }
  }

  const createdContacts = []
  const resolved = lines.map((line) => {
    const result = ensureImportContact(contacts, line.speaker)
    if (result.created && result.contact) createdContacts.push(result.contact)
    return {
      text: line.text,
      contactId: result.id,
      isPlayer: isPlayerSpeaker(line.speaker),
    }
  })

  const npcIds = []
  for (const line of resolved) {
    if (!line.isPlayer && !npcIds.includes(line.contactId)) npcIds.push(line.contactId)
  }
  if (!npcIds.length) {
    return { entries: [], createdContacts, partnerId: null, error: 'noNpc' }
  }

  // 1:1 partner for player choices / DM thread key — first NPC speaker in
  // the paste (SMS and Pixly 1:1 both key the conversation off one contact).
  const partnerId = npcIds[0]
  const entries = []

  for (const line of resolved) {
    if (mode === 'dm') {
      if (line.isPlayer) {
        entries.push({
          type: 'choice',
          thread: partnerId,
          prompt: '',
          options: [{ text: line.text, then: [] }],
        })
      } else {
        entries.push({
          type: 'dm',
          thread: partnerId,
          from: line.contactId,
          text: line.text,
        })
      }
      continue
    }

    // sms (default)
    if (line.isPlayer) {
      entries.push({
        type: 'choice',
        contact: partnerId,
        prompt: '',
        options: [{ text: line.text, then: [] }],
      })
    } else {
      entries.push({
        type: 'message',
        contact: line.contactId,
        text: line.text,
      })
    }
  }

  return { entries, createdContacts, partnerId, error: null }
}
