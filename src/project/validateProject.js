// Scans a loaded project for broken references and structural chapter
// problems the engine won't catch — findContact()/findThread()
// (engine/stores/story.js) fail *silently* on a bad id (synthetic stub, no
// error), and a chapter with no path in from entryChapterId just stops being
// reachable without any warning. Same leaf-module convention as
// findReferences.js: pure, no Pinia store dependency, usable from a plain
// button handler.

import { CUSTOM_ENTRY_TYPE_BY_TYPE } from '@/engine/apps/entryTypeRegistry'

function walkEffectsRequires(refs, requires, effects, label) {
  if (requires?.following) {
    for (const id of Object.keys(requires.following))
      refs.push({ kind: 'contact', id, label: `${label} (condition)` })
  }
  if (effects?.social) {
    for (const id of Object.keys(effects.social))
      refs.push({ kind: 'contact', id, label: `${label} (effet social)` })
  }
  const newFollower = effects?.newFollower
  if (typeof newFollower === 'string') {
    refs.push({ kind: 'contact', id: newFollower, label: `${label} (effet newFollower)` })
  } else if (Array.isArray(newFollower)) {
    for (const id of newFollower)
      refs.push({ kind: 'contact', id, label: `${label} (effet newFollower)` })
  }
}

// Collects every contact/thread reference found anywhere in the project,
// regardless of whether the target exists — same field list and traversal
// shape as findReferences.js, inverted: that scanner asks "does THIS id
// appear anywhere", this one asks "what does every reference point at".
function collectReferences(project) {
  const refs = []

  function walkTimeline(timeline, chapterLabel) {
    ;(timeline || []).forEach((entry, i) => {
      const label = `${chapterLabel} → ${entry.type} #${i + 1}`
      switch (entry.type) {
        case 'message':
          if (entry.contact) refs.push({ kind: 'contact', id: entry.contact, label })
          break
        case 'choice':
          if (entry.app) refs.push({ kind: 'app', id: entry.app, label })
          if (!entry.app && entry.contact) refs.push({ kind: 'contact', id: entry.contact, label })
          if (entry.thread) refs.push({ kind: 'thread', id: entry.thread, label })
          ;(entry.options || []).forEach((option, j) => {
            const optLabel = `${label} → option ${j + 1}`
            walkEffectsRequires(refs, option.requires, option.effects, optLabel)
            walkTimeline(option.then, optLabel)
          })
          break
        case 'dm':
          if (entry.from) refs.push({ kind: 'contact', id: entry.from, label })
          if (entry.thread) refs.push({ kind: 'thread', id: entry.thread, label })
          break
        case 'appDm':
          if (entry.app) refs.push({ kind: 'app', id: entry.app, label })
          if (entry.from) refs.push({ kind: 'contact', id: entry.from, label })
          if (entry.thread) refs.push({ kind: 'thread', id: entry.thread, label })
          break
        case 'call':
          if (entry.contact) refs.push({ kind: 'contact', id: entry.contact, label })
          ;(entry.script || []).forEach((line, k) => {
            if (line.from)
              refs.push({ kind: 'contact', id: line.from, label: `${label} → script ${k + 1}` })
          })
          break
        case 'hallucination':
          ;(entry.messages || []).forEach((m, k) => {
            if (m.from)
              refs.push({ kind: 'contact', id: m.from, label: `${label} → message ${k + 1}` })
          })
          break
        case 'fakeTyping':
          if (entry.mode === 'dm') {
            if (entry.thread) refs.push({ kind: 'thread', id: entry.thread, label })
            if (entry.from) refs.push({ kind: 'contact', id: entry.from, label })
          } else if (entry.contact) {
            refs.push({ kind: 'contact', id: entry.contact, label })
          }
          break
        case 'post':
          if (entry.author) refs.push({ kind: 'contact', id: entry.author, label })
          ;(entry.comments || []).forEach((c, k) => {
            if (c.author)
              refs.push({ kind: 'contact', id: c.author, label: `${label} → commentaire ${k + 1}` })
          })
          break
        case 'reel':
          if (entry.author) refs.push({ kind: 'contact', id: entry.author, label })
          break
        case 'photo':
          if (entry.from) refs.push({ kind: 'contact', id: entry.from, label })
          break
        case 'story':
          if (entry.contact) refs.push({ kind: 'contact', id: entry.contact, label })
          break
        default: {
          // Additive fallback for plug-in entry types (see
          // src/engine/apps/entryTypeRegistry.js) — only reached for a
          // type none of the cases above matches.
          const customType = CUSTOM_ENTRY_TYPE_BY_TYPE[entry.type]
          for (const ref of customType?.collectReferences?.(entry) || []) {
            refs.push({ ...ref, label: ref.label || label })
          }
          break
        }
      }
      walkEffectsRequires(refs, entry.requires, entry.effects, label)
    })
  }

  for (const chapter of project.chapters || []) {
    const label = chapter.title || chapter.id
    ;(chapter.next || []).forEach((link, j) => {
      walkEffectsRequires(refs, link.requires, undefined, `${label} → arrow ${j + 1}`)
    })
    walkTimeline(chapter.timeline, label)
  }

  for (const thread of project.threads || []) {
    ;(thread.participants || []).forEach((id) => {
      refs.push({
        kind: 'contact',
        id,
        label: `threads.js → ${thread.name || thread.id} (participant)`,
      })
    })
  }

  const seed = project.seed || {}
  for (const [contactId, entries] of Object.entries(seed.messages || {})) {
    refs.push({ kind: 'contact', id: contactId, label: `seed/messages → ${contactId} (key)` })
    ;(entries || []).forEach((e, k) => {
      if (e.from)
        refs.push({
          kind: 'contact',
          id: e.from,
          label: `seed/messages → ${contactId} (message ${k + 1})`,
        })
    })
  }
  for (const [threadId, entries] of Object.entries(seed.dms || {})) {
    refs.push({ kind: 'thread', id: threadId, label: `seed/dms → ${threadId} (key)` })
    ;(entries || []).forEach((e, k) => {
      if (e.from)
        refs.push({
          kind: 'contact',
          id: e.from,
          label: `seed/dms → ${threadId} (message ${k + 1})`,
        })
    })
  }
  for (const bucketName of ['posts', 'reels']) {
    ;(seed[bucketName] || []).forEach((post, k) => {
      if (post.author)
        refs.push({ kind: 'contact', id: post.author, label: `seed/${bucketName} → #${k + 1}` })
      ;(post.comments || []).forEach((c, ck) => {
        if (c.author)
          refs.push({
            kind: 'contact',
            id: c.author,
            label: `seed/${bucketName} → #${k + 1} (commentaire ${ck + 1})`,
          })
      })
    })
  }
  ;(seed.photos || []).forEach((photo, k) => {
    if (photo.from) refs.push({ kind: 'contact', id: photo.from, label: `seed/photos → #${k + 1}` })
  })

  return refs
}

function contactExists(project, id) {
  return id === 'me' || (project.contacts || []).some((c) => c.id === id)
}

// A thread id is also valid if it's a bare contact id — findThread()
// synthesizes an implicit 1:1 thread for any id not found in threads.js.
function threadExists(project, id) {
  return (project.threads || []).some((t) => t.id === id) || contactExists(project, id)
}

function appExists(project, id) {
  return (project.customApps || []).some((a) => a.id === id)
}

// Whether a `requires` object actually constrains anything — an edge with
// none of these set always passes, i.e. is a genuine unconditional
// fallback. Mirrors checkConditions()'s own notion of "nothing to check"
// (engine/stores/story.js), kept local here since this file stays
// dependency-free from the store (see header comment).
function hasAnyCondition(requires) {
  if (!requires) return false
  if (requires.following && Object.keys(requires.following).length) return true
  if (requires.flags && Object.keys(requires.flags).length) return true
  if (requires.collections && Object.keys(requires.collections).length) return true
  return false
}

// Small, object-only deep-equal — `requires` is always plain
// {flags?, following?, collections?} nesting, never an array, so this
// doesn't need the general-purpose machinery a full deep-equal would.
function requiresEqual(a, b) {
  return deepEqualPlain(a || {}, b || {})
}
function deepEqualPlain(a, b) {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a === b
  const aKeys = Object.keys(a)
  const bKeys = Object.keys(b)
  if (aKeys.length !== bKeys.length) return false
  return aKeys.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqualPlain(a[k], b[k]))
}

// @param project - story.project: {chapters, threads, seed, manifest}
// @returns {{errors: string[], warnings: string[]}}
export function validateProject(project) {
  const errors = []
  const warnings = []
  if (!project) return { errors, warnings }

  for (const ref of collectReferences(project)) {
    const ok =
      ref.kind === 'contact'
        ? contactExists(project, ref.id)
        : ref.kind === 'app'
          ? appExists(project, ref.id)
          : threadExists(project, ref.id)
    if (!ok) {
      const noun =
        ref.kind === 'contact' ? 'contact' : ref.kind === 'app' ? 'application' : 'thread'
      errors.push(`${ref.label} → ${noun} not found: "${ref.id}"`)
    }
  }

  const chapters = project.chapters || []
  const chapterIds = new Set(chapters.map((c) => c.id))

  const entryId = project.manifest?.entryChapterId
  if (entryId && !chapterIds.has(entryId)) {
    errors.push(
      `project.json → entryChapterId "${entryId}" does not match any chapter — the game will not start`,
    )
  }

  // Every authored arrow (chapter.next) must point at a real chapter — a
  // dangling one would make startChapter() a silent no-op at runtime
  // (see story.js's advance()), so this is an error, not a warning.
  for (const chapter of chapters) {
    ;(chapter.next || []).forEach((link, j) => {
      if (!chapterIds.has(link.to)) {
        errors.push(
          `Chapter "${chapter.title || chapter.id}" → arrow ${j + 1} points to a chapter not found: "${link.to}"`,
        )
      }
    })
  }

  // Reachability from entryChapterId, following every `next.to` regardless
  // of its `requires` (a path existing at all is what matters here — which
  // branch a given player takes is a runtime question, not a structural
  // one). A chapter no arrow ever leads to (and that isn't the entry
  // itself) is unreachable by construction — worth a warning since nothing
  // else in the editor would surface it (see docs/routes-and-branching.md).
  if (entryId && chapterIds.has(entryId)) {
    const byId = new Map(chapters.map((c) => [c.id, c]))
    const seen = new Set([entryId])
    const queue = [entryId]
    while (queue.length) {
      const chapter = byId.get(queue.shift())
      for (const link of chapter?.next || []) {
        if (link.to && chapterIds.has(link.to) && !seen.has(link.to)) {
          seen.add(link.to)
          queue.push(link.to)
        }
      }
    }
    for (const chapter of chapters) {
      if (!seen.has(chapter.id)) {
        warnings.push(
          `Chapter "${chapter.title || chapter.id}" unreachable from the start of the story (no arrow leads there)`,
        )
      }
    }
  }

  // Two structural checks, both warnings (not errors) — neither PROVES a
  // real mistake (an author might genuinely want every branch of a hub
  // chapter to be conditional, or leave a duplicate condition as a
  // deliberate no-op), but nothing else in the editor surfaces either case
  // (see docs/routes-and-branching.md's "Limites connues" — cycles are
  // fine by design and not checked here, this is specifically about a
  // chapter that can dead-end silently at runtime, or an edge that can
  // never fire).
  for (const chapter of chapters) {
    const edges = chapter.next || []
    if (!edges.length) continue
    const label = chapter.title || chapter.id

    if (edges.every((link) => hasAnyCondition(link.requires))) {
      warnings.push(
        `Chapter "${label}": every outgoing arrow has a condition, none is a fallback — if none match in play, the story stops here silently`,
      )
    }

    edges.forEach((link, j) => {
      for (let k = 0; k < j; k++) {
        if (requiresEqual(link.requires, edges[k].requires)) {
          warnings.push(
            `Chapter "${label}": arrow ${j + 1} has exactly the same condition as arrow ${k + 1} — will never be taken (the first match wins)`,
          )
          break
        }
      }
    })
  }

  return { errors, warnings }
}

// Collects every asset-relative-path field across the project, deduped by
// path with every referencing location kept as a label — existence isn't
// checked here (no fs access in the renderer); see project:checkAssets IPC.
// @returns {{path: string, labels: string[]}[]}
export function collectAssetPaths(project) {
  const map = new Map()
  function add(assetPath, label) {
    if (!assetPath) return
    if (!map.has(assetPath)) map.set(assetPath, [])
    map.get(assetPath).push(label)
  }

  for (const contact of project.contacts || []) {
    add(contact.avatar, `${contact.name || contact.id} (avatar)`)
    add(contact.socialAvatar, `${contact.name || contact.id} (avatar Pixly)`)
  }

  function walkTimeline(timeline, chapterLabel) {
    ;(timeline || []).forEach((entry, i) => {
      const label = `${chapterLabel} → ${entry.type} #${i + 1}`
      add(entry.image, label)
      add(entry.media, label)
      add(entry.url, label)
      if (entry.type === 'choice') {
        ;(entry.options || []).forEach((option, j) =>
          walkTimeline(option.then, `${label} → option ${j + 1}`),
        )
      }
    })
  }
  for (const chapter of project.chapters || []) {
    const chapterLabel = chapter.title || chapter.id
    walkTimeline(chapter.timeline, chapterLabel)
    const end = chapter.endScreen
    if (end) {
      add(end.messageImage, `${chapterLabel} → end of story (message image)`)
      add(end.image, `${chapterLabel} → end of story (end screen image)`)
    }
  }

  const seed = project.seed || {}
  for (const [contactId, entries] of Object.entries(seed.messages || {})) {
    ;(entries || []).forEach((e, k) =>
      add(e.image, `seed/messages → ${contactId} (message ${k + 1})`),
    )
  }
  for (const [threadId, entries] of Object.entries(seed.dms || {})) {
    ;(entries || []).forEach((e, k) => add(e.image, `seed/dms → ${threadId} (message ${k + 1})`))
  }
  for (const bucketName of ['posts', 'reels']) {
    ;(seed[bucketName] || []).forEach((post, k) =>
      add(post.image || post.media, `seed/${bucketName} → #${k + 1}`),
    )
  }
  ;(seed.photos || []).forEach((photo, k) => add(photo.url, `seed/photos → #${k + 1}`))

  return [...map.entries()].map(([path, labels]) => ({ path, labels }))
}
