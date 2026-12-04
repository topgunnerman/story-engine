import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { register } from 'node:module'
import { fileURLToPath } from 'node:url'

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src')
register(
  `data:text/javascript,${encodeURIComponent(`
import path from 'node:path'
export async function resolve(specifier, context, nextResolve) {
  let next = specifier
  if (specifier.startsWith('@/')) {
    next = ${JSON.stringify(srcRoot)} + '/' + specifier.slice(2)
  }
  if (next.startsWith('/') && !path.extname(next)) next += '.js'
  return nextResolve(next, context)
}
`)}`,
  pathToFileURL('./'),
)

const {
  parseConversationText,
  importConversation,
  findExistingContact,
  isPlayerSpeaker,
} = await import('../src/editor/utils/importConversation.js')

function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}

const sample = `
CONVERSATION 1
==============
1  Ally:    Hey, are you free later?
2  Player:  Yeah, what time?
3  Ally:    Around three.
Contacts: ignore this
`

const parsed = parseConversationText(sample)
assert(parsed.length === 3, `expected 3 lines, got ${parsed.length}`)
assert(isPlayerSpeaker('Player'), 'Player should be player')
assert(!isPlayerSpeaker('Ally'), 'Ally should not be player')

const contacts = [{ id: 'me', name: 'Me', color: '#4c8bf5' }]
const sms = importConversation({ text: sample, mode: 'sms', contacts })
assert(sms.entries.length === 3, 'sms entry count')
assert(sms.createdContacts.length === 1, 'created ally')
assert(sms.createdContacts[0].id === 'ally', 'ally id')
assert(sms.createdContacts[0].color === '#4c8bf5', 'default color')
assert(sms.entries[0].type === 'message' && sms.entries[0].contact === 'ally', 'npc message')
assert(sms.entries[1].type === 'choice' && sms.entries[1].contact === 'ally', 'player choice')
assert(sms.entries[1].options[0].text.includes('Yeah'), 'choice text')

const contacts2 = [
  { id: 'me', name: 'Me', color: '#4c8bf5' },
  { id: 'ally', name: 'Ally', color: '#112233' },
]
const sms2 = importConversation({ text: 'Ally: hi\nPlayer: yo', mode: 'sms', contacts: contacts2 })
assert(sms2.createdContacts.length === 0, 'known contact not recreated')
assert(sms2.entries[0].contact === 'ally', 'reuse ally id')
assert(findExistingContact(contacts2, 'ALLY')?.id === 'ally', 'case-insensitive name match')

const dmContacts = [
  { id: 'me', name: 'Me', color: '#4c8bf5' },
  { id: 'ally', name: 'Ally', color: '#112233' },
]
const dm = importConversation({ text: 'Ally: dm hi\nYou: dm yo', mode: 'dm', contacts: dmContacts })
assert(dm.entries[0].type === 'dm' && dm.entries[0].thread === 'ally', 'dm npc')
assert(dm.entries[1].type === 'choice' && dm.entries[1].thread === 'ally', 'dm choice')

console.log('check-import-conversation: ok')
