// Shared cloud-sync state (see docs/cloud-sync-rclone-plan.md) — module-level
// refs, not per-call state, same shape as useAssetLibrary.js. Both the
// toolbar status button (CloudSyncButton.vue) and the management dialog it
// opens need to see the exact same live state (installed/connected/syncing)
// without prop-drilling through EditorPage.vue, and either could trigger a
// refresh the other must reflect.
import { computed, ref } from 'vue'
import { Notify } from 'quasar'
import { useStoryStore } from '@/engine/stores/story'
import { useEditorI18n } from '@/editor/i18n'

const rcloneInstalled = ref(null) // null = not checked yet
const installing = ref(false)
const installProgress = ref({ stage: '', percent: 0 })
const remotes = ref([])
const connecting = ref(null) // providerKey | 'advanced' | null
const syncing = ref(null) // 'push' | 'pull' | null
const jobProgress = ref(null)
// { lastSyncedAt, device } read from the project's own cloudsync.json (see
// cloudSync.js) — travels WITH the pushed/pulled content, not a
// this-machine-only note, so it reflects the real last-sync state even for
// a project just pulled fresh on a machine that never pushed itself.
const syncState = ref(null)

// Periodic background push (user feedback 2026-08-17) — every 5 minutes,
// silent (no success toast, errors only). No need to track "was there a
// real change since" here: rclone only retransfers what actually differs
// (checksum/date), so a no-op tick costs almost nothing — simpler and
// safer than hooking every local save point (chapters/contacts/game/
// i18n/seed/assets, a good dozen spots in EditorPage.vue).
const AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000
const AUTO_SYNC_KEY = 'stories-engine-cloud-autosync'
function readAutoSyncPref() {
  try {
    return localStorage.getItem(AUTO_SYNC_KEY) === 'true'
  } catch {
    return false
  }
}
const autoSyncEnabled = ref(readAutoSyncPref())
let autoSyncTimer = null

let unsubscribeInstallProgress = null
let pollTimer = null

export function useCloudSync() {
  const story = useStoryStore()
  const { t } = useEditorI18n()

  const selectedRemote = computed(() => story.project?.manifest?.cloudSync?.remote || '')

  function slugify(str) {
    return (
      String(str || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'project'
    )
  }
  const remotePath = computed(
    () =>
      story.project?.manifest?.cloudSync?.remotePath ||
      `stories-engine/${slugify(story.project?.manifest?.name)}`,
  )

  // Single glance status for the toolbar button — the dialog reads the same
  // finer-grained refs (installing/installProgress/syncing/jobProgress) for
  // its own detailed display.
  const status = computed(() => {
    if (rcloneInstalled.value === null) return 'checking'
    if (installing.value) return 'installing'
    if (!rcloneInstalled.value) return 'not-installed'
    if (syncing.value) return 'syncing'
    if (!selectedRemote.value) return 'not-connected'
    return 'ready'
  })

  // One cloud account at a time (user feedback 2026-08-17) —
  // CloudProviderConnect.vue uses this to hide connect buttons while a
  // remote already exists. UI constraint only, not enforced in the main
  // process (not a real security boundary, just a simplicity preference
  // for single-account use).
  const atConnectionLimit = computed(() => remotes.value.length >= 1)

  async function checkRclone() {
    const res = await window.storieAPI.cloud.checkRclone()
    rcloneInstalled.value = res.installed
    if (res.installed) loadRemotes()
  }

  async function doInstallRclone() {
    installing.value = true
    installProgress.value = { stage: '', percent: 0 }
    unsubscribeInstallProgress = window.storieAPI.cloud.onInstallProgress((progress) => {
      installProgress.value = progress
    })
    try {
      await window.storieAPI.cloud.installRclone()
      rcloneInstalled.value = true
      await loadRemotes()
    } catch (err) {
      Notify.create({ type: 'negative', message: err.message || String(err) })
    } finally {
      installing.value = false
      unsubscribeInstallProgress?.()
      unsubscribeInstallProgress = null
    }
  }

  async function loadRemotes() {
    remotes.value = await window.storieAPI.cloud.listRemotes()
  }

  // The project's cloud target lives in project.json (manifest.cloudSync),
  // not game.js — same immediate-write pattern as entryChapterId in
  // GameForm.vue (project:saveManifest, not EditorPage.vue's generic
  // autosave/dirty flow).
  function ensureCloudSyncField() {
    if (!story.project.manifest) story.project.manifest = {}
    if (!story.project.manifest.cloudSync) story.project.manifest.cloudSync = {}
    return story.project.manifest.cloudSync
  }
  async function saveManifestNow() {
    await window.storieAPI.saveManifest({
      rootPath: story.project.rootPath,
      manifest: JSON.parse(JSON.stringify(story.project.manifest)),
    })
  }

  async function selectRemote(name) {
    ensureCloudSyncField().remote = name
    await saveManifestNow()
  }

  function setRemotePath(value) {
    ensureCloudSyncField().remotePath = value
    saveManifestNow()
  }

  function uniqueRemoteName(base) {
    if (!remotes.value.includes(base)) return base
    let n = 2
    while (remotes.value.includes(`${base}-${n}`)) n++
    return `${base}-${n}`
  }

  // Shared by the 3 quick-connect buttons AND the advanced form (see
  // CloudProviderConnect.vue) — same IPC call either way, only
  // `providerKey` vs `type`/`options` differ (see cloudSync.js's own
  // QUICK_PROVIDERS table). `skipSelect` is for CloudLoadButton.vue
  // (OpenProjectPage.vue, no project open yet — story.project is null,
  // there's nothing to write manifest.cloudSync onto).
  async function connect({ connectingKey, name, providerKey, type, options, skipSelect = false }) {
    connecting.value = connectingKey
    try {
      await window.storieAPI.cloud.connectProvider({ name, providerKey, type, options })
      await loadRemotes()
      if (!skipSelect) await selectRemote(name)
      Notify.create({ type: 'positive', message: t('cloudSyncPanel.remoteConnected') })
      return true
    } catch (err) {
      Notify.create({ type: 'negative', message: err.message || t('cloudSyncPanel.connectError') })
      return false
    } finally {
      connecting.value = null
    }
  }

  // Projects found under PROJECTS_ROOT on this remote (see cloudSync.js) —
  // feeds "Load from cloud". Thin wrapper, no shared state here: the list
  // only makes sense for the remote currently shown in CloudLoadButton.vue,
  // kept as local state there.
  async function listRemoteProjects(remote) {
    return window.storieAPI.cloud.listRemoteProjects({ remote })
  }

  async function disconnectRemote(name) {
    await window.storieAPI.cloud.disconnectRemote({ name })
    if (selectedRemote.value === name) {
      ensureCloudSyncField().remote = undefined
      await saveManifestNow()
    }
    await loadRemotes()
  }

  // Deletes the current project's remote folder (not just the rclone
  // connection) — explicit user choice at disconnect time (see
  // CloudSyncButton.vue confirmDisconnect), never an automatic side
  // effect.
  async function purgeRemotePath() {
    await window.storieAPI.cloud.purgePath({
      remote: selectedRemote.value,
      remotePath: remotePath.value,
    })
  }

  async function loadSyncState() {
    if (!story.project?.rootPath) {
      syncState.value = null
      return
    }
    syncState.value = await window.storieAPI.cloud.readSyncState({
      rootPath: story.project.rootPath,
    })
  }

  function stopPolling() {
    if (pollTimer) clearInterval(pollTimer)
    pollTimer = null
  }

  // `silent`: no success toast (used by background auto-push — a toast
  // every 5 minutes would get annoying fast). Errors are ALWAYS surfaced,
  // silent or not: an auto-push failing in a loop without ever saying so
  // would be worse than an extra toast.
  function pollJob(jobid, { onSuccess, silent = false } = {}) {
    stopPolling()
    pollTimer = setInterval(async () => {
      try {
        const { status: jobStatus, stats } = await window.storieAPI.cloud.jobStatus({ jobid })
        jobProgress.value = stats
        if (jobStatus.finished) {
          stopPolling()
          syncing.value = null
          jobProgress.value = null
          if (jobStatus.success) {
            if (!silent)
              Notify.create({ type: 'positive', message: t('cloudSyncPanel.syncSuccess') })
            onSuccess?.()
          } else {
            Notify.create({
              type: 'negative',
              message: jobStatus.error || t('cloudSyncPanel.syncError'),
            })
          }
        }
      } catch (err) {
        stopPolling()
        syncing.value = null
        Notify.create({ type: 'negative', message: err.message || t('cloudSyncPanel.syncError') })
      }
    }, 700)
  }

  async function runSync(direction, { silent = false } = {}) {
    syncing.value = direction
    jobProgress.value = null
    try {
      const payload = {
        rootPath: story.project.rootPath,
        remote: selectedRemote.value,
        remotePath: remotePath.value,
      }
      if (direction === 'push') {
        // cloudsync.json is rewritten and included in THIS push before the
        // transfer even starts (see cloudSync.js) — displayed state can
        // therefore update immediately; no need to wait for the job to
        // finish for that.
        const res = await window.storieAPI.cloud.push(payload)
        syncState.value = res.state
        pollJob(res.jobid, { silent })
      } else {
        // Pull: local cloudsync.json only reflects remote content once the
        // transfer finishes — re-read afterwards (onSuccess), not guessed
        // ahead of time.
        const res = await window.storieAPI.cloud.pull(payload)
        pollJob(res.jobid, { onSuccess: loadSyncState, silent })
      }
    } catch (err) {
      syncing.value = null
      Notify.create({ type: 'negative', message: err.message || t('cloudSyncPanel.syncError') })
    }
  }

  // Shared timer (one for the whole editor session, no matter how many
  // times useCloudSync() is called) — started/stopped by CloudSyncButton.vue
  // on its own lifecycle (mounted while a project is open in EditorPage.vue),
  // not by opening/closing the dialog.
  function startAutoSync() {
    if (autoSyncTimer) return
    autoSyncTimer = setInterval(() => {
      if (
        autoSyncEnabled.value &&
        rcloneInstalled.value &&
        selectedRemote.value &&
        !syncing.value &&
        story.project?.rootPath
      ) {
        runSync('push', { silent: true })
      }
    }, AUTO_SYNC_INTERVAL_MS)
  }

  function stopAutoSync() {
    if (autoSyncTimer) clearInterval(autoSyncTimer)
    autoSyncTimer = null
  }

  function setAutoSyncEnabled(value) {
    autoSyncEnabled.value = value
    try {
      localStorage.setItem(AUTO_SYNC_KEY, String(value))
    } catch {
      // storage unavailable — preference not persisted, stays active for
      // this session.
    }
    if (value) {
      // Enabling immediately triggers a first silent push (no need to wait
      // up to 5 minutes for the first backup), then resumes the normal
      // interval.
      if (selectedRemote.value && !syncing.value) runSync('push', { silent: true })
      startAutoSync()
    } else {
      stopAutoSync()
    }
  }

  return {
    rcloneInstalled,
    installing,
    installProgress,
    remotes,
    connecting,
    syncing,
    jobProgress,
    syncState,
    autoSyncEnabled,
    selectedRemote,
    remotePath,
    status,
    atConnectionLimit,
    checkRclone,
    doInstallRclone,
    loadRemotes,
    connect,
    listRemoteProjects,
    disconnectRemote,
    purgeRemotePath,
    loadSyncState,
    selectRemote,
    setRemotePath,
    uniqueRemoteName,
    runSync,
    stopPolling,
    startAutoSync,
    stopAutoSync,
    setAutoSyncEnabled,
  }
}
