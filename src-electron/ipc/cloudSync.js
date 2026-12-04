// Cloud sync — project backup/restore via rclone (see
// docs/cloud-sync-rclone-plan.md for the full plan and points not yet
// verified in real conditions). The rclone daemon (`rcd` mode) runs
// LOCALLY ONLY — bound to 127.0.0.1, free port chosen by the OS, random
// auth token regenerated each editor launch — and exposes a JSON API this
// module drives. The renderer never talks to rclone directly: everything
// goes through the ipcMain handlers below, like the rest of the app (see
// project.js/android.js).
//
// `rclone.conf` (where connected remotes' OAuth tokens live) is stored in
// CLEARTEXT under userData/rclone-toolchain/ — protected only by the OS
// user-profile permissions, the same trust model as most desktop-app
// credentials. Encryption via `rclone config encryption set` driven over
// stdin (same pattern as `acceptLicenses()` in androidToolchain.js for
// Android SDK licenses) was tried then abandoned: confirmed broken against
// a real build (the subprocess waits for an extra input the script does
// not provide, `Failed to read line: EOF`) — impossible to debug blindly
// without a real rclone to iterate against. Reliability > encryption for
// this v1; revisit if needed (see docs/cloud-sync-rclone-plan.md).
import { app, ipcMain } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import os from 'node:os'
import crypto from 'node:crypto'
import spawn from 'cross-spawn'
import { detectRclone, installRclone, getRcloneBin } from './rcloneToolchain.js'

// Bookkeeping file pushed/pulled LIKE THE REST of the project (not
// separate) — travels with the synced content, so it's readable after a
// pull on any machine, without depending on local state that would only
// exist on the machine that last pushed. Never loaded by project.js
// (project:load ignores it, like any unknown root file) nor copied into
// the exported game (shellAssembly.js only copies project files it knows
// explicitly).
const SYNC_STATE_FILE = 'cloudsync.json'

function readSyncState(rootPath) {
  const statePath = path.join(rootPath, SYNC_STATE_FILE)
  if (!fs.existsSync(statePath)) return null
  try {
    return JSON.parse(fs.readFileSync(statePath, 'utf-8'))
  } catch {
    return null
  }
}

function writeSyncState(rootPath) {
  const state = { lastSyncedAt: new Date().toISOString(), device: os.hostname() }
  fs.writeFileSync(
    path.join(rootPath, SYNC_STATE_FILE),
    JSON.stringify(state, null, 2) + '\n',
    'utf-8',
  )
  return state
}

export function getRcloneToolchainRoot() {
  return path.join(app.getPath('userData'), 'rclone-toolchain')
}

function getConfigPath() {
  return path.join(getRcloneToolchainRoot(), 'rclone.conf')
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
  })
}

// One shared daemon for the whole Electron session, started on first
// need (not at app launch), killed cleanly on quit (see
// stopCloudSyncOnQuit, called from electron-main.js the same way
// stopWebPreviewOnQuit already is for the web preview server).
let daemon = null // { process, port, user, pass }
let daemonStarting = null // in-flight Promise — avoids a double-spawn if two IPC calls arrive at once.

// Pure HTTP layer, no side effects on module state — takes the target
// daemon as an explicit parameter rather than reading the ambient
// `daemon` variable, so waitForDaemonReady() (called DURING startup,
// where connection failures are normal/expected until rclone finishes
// binding its port) can retry without triggering the "dead daemon"
// cleanup below in rcCall().
async function rawRcCall(target, method, body) {
  const auth = Buffer.from(`${target.user}:${target.pass}`).toString('base64')
  const res = await fetch(`http://127.0.0.1:${target.port}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${auth}` },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let json
  try {
    json = text ? JSON.parse(text) : {}
  } catch {
    throw new Error(`Invalid rclone response for ${method}: ${text.slice(0, 500)}`)
  }
  if (!res.ok) {
    throw new Error(json.error || `rclone call ${method} failed (${res.status})`)
  }
  return json
}

async function rcCall(method, body = {}) {
  if (!daemon) throw new Error('rclone daemon not started.')
  try {
    return await rawRcCall(daemon, method, body)
  } catch (err) {
    // fetch() throws a TypeError (not a plain Error) specifically for a
    // network failure (connection refused/reset) — distinct from a real
    // rclone error response (already a clean Error from rawRcCall above,
    // not a TypeError). The process probably crashed or stalled between
    // calls (see the stdio:'ignore' comment in startDaemon — that was the
    // most likely observed cause), not just THIS request having an
    // isolated problem. Drop it rather than keep a dead reference: the
    // next ensureDaemonStarted() (called by every cloud:* handler before
    // its own rcCall) will restart it — just retry the action, no need to
    // reopen the editor.
    if (err instanceof TypeError) {
      daemon = null
      throw new Error(
        `The rclone daemon stopped responding (${err.message}) — retry; it will restart automatically.`,
      )
    }
    throw err
  }
}

async function waitForDaemonReady(target, timeoutMs = 8000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      await rawRcCall(target, 'core/pid', {})
      return
    } catch {
      await new Promise((r) => setTimeout(r, 150))
    }
  }
  throw new Error('The rclone daemon is not responding.')
}

async function startDaemon() {
  const toolchainRoot = getRcloneToolchainRoot()
  if (!detectRclone(toolchainRoot)) {
    throw new Error(
      'rclone is not installed — install it from the Cloud panel before continuing.',
    )
  }

  const port = await getFreePort()
  const user = 'stories-engine'
  const pass = crypto.randomBytes(24).toString('hex')
  const configPath = getConfigPath()
  fs.mkdirSync(path.dirname(configPath), { recursive: true })

  const proc = spawn(
    getRcloneBin(toolchainRoot),
    [
      'rcd',
      `--rc-addr=127.0.0.1:${port}`,
      `--rc-user=${user}`,
      `--rc-pass=${pass}`,
      `--config=${configPath}`,
    ],
    // 'ignore' on all 3, not 'pipe' — this is a LONG-RUNNING daemon (the
    // whole editor session), not a short one-shot command. rclone logs
    // every RC request to stdout/stderr; a 'pipe' stream nobody ever reads
    // fills up its OS buffer (~64KB on Windows) after enough requests, and
    // the child then BLOCKS on write — which looks like the daemon has
    // silently died (fetch failed / connection reset) even though the
    // process is still technically alive. Confirmed against a real report:
    // worked for the first several actions in a session, broke once more
    // RC calls had accumulated. We never read this daemon's own
    // stdout/stderr for anything (errors come back in the RC JSON response
    // body) — 'ignore' is correct here, not a workaround.
    { stdio: 'ignore' },
  )
  proc.on('exit', () => {
    if (daemon?.process === proc) daemon = null
  })

  daemon = { process: proc, port, user, pass }
  await waitForDaemonReady(daemon)
  return daemon
}

async function ensureDaemonStarted() {
  if (daemon) return daemon
  if (!daemonStarting) {
    daemonStarting = startDaemon().finally(() => {
      daemonStarting = null
    })
  }
  return daemonStarting
}

export function stopCloudSyncOnQuit() {
  if (daemon?.process && !daemon.process.killed) {
    daemon.process.kill()
  }
  daemon = null
}

// The 3 one-click providers on the Cloud panel (see
// docs/cloud-sync-rclone-plan.md §UI) — just the exact rclone provider
// name behind each button, no extra options (rclone handles OAuth itself:
// opens the system browser, waits for the callback). Advanced mode passes
// `type` directly (see cloud:connectProvider below) rather than going
// through this table.
const QUICK_PROVIDERS = {
  gdrive: 'drive',
  onedrive: 'onedrive',
  dropbox: 'dropbox',
}

// Conventional root under which a project is pushed by default (see
// useCloudSync.js `remotePath`) — the only root cloud:listRemoteProjects
// explores. A project pushed under a custom `remotePath` will not show up
// in "Load from cloud" (known limitation; see
// docs/cloud-sync-rclone-plan.md).
const PROJECTS_ROOT = 'stories-engine'

export function registerCloudSyncHandlers(mainWindow) {
  ipcMain.handle('cloud:checkRclone', async () => {
    return { installed: detectRclone(getRcloneToolchainRoot()) }
  })

  ipcMain.handle('cloud:installRclone', async () => {
    await installRclone(getRcloneToolchainRoot(), (progress) => {
      mainWindow.webContents.send('cloud:installProgress', progress)
    })
    return { installed: true }
  })

  // Full catalog of the 70+ rclone providers (id/name/description/options
  // schema) — feeds the Cloud panel's advanced "Other provider" mode. No
  // cache here: rclone answers in a few ms, and this catalog only changes
  // with the rclone version itself.
  ipcMain.handle('cloud:listProviders', async () => {
    await ensureDaemonStarted()
    const res = await rcCall('config/providers')
    return res.providers || []
  })

  ipcMain.handle('cloud:listRemotes', async () => {
    await ensureDaemonStarted()
    const res = await rcCall('config/listremotes')
    return res.remotes || []
  })

  // Lists PROJECTS_ROOT subfolders on this remote — feeds "Load from
  // cloud" (OpenProjectPage.vue, before any project is open, so nothing
  // to read from story.project here). Nothing pushed yet from this
  // account = missing root folder on the remote, treated as an empty
  // list rather than an error (the exact rclone error for "folder not
  // found" could not be verified against a real remote in this
  // environment — the filter below is a heuristic; see
  // docs/cloud-sync-rclone-plan.md).
  ipcMain.handle('cloud:listRemoteProjects', async (_evt, { remote }) => {
    await ensureDaemonStarted()
    try {
      const res = await rcCall('operations/list', {
        fs: `${remote}:`,
        remote: PROJECTS_ROOT,
        opt: { recurse: false },
      })
      return (res.list || []).filter((item) => item.IsDir).map((item) => item.Name)
    } catch (err) {
      const message = err.message || ''
      if (/not found|doesn.t exist|404/i.test(message)) return []
      throw err
    }
  })

  // `providerKey` selects one of the 3 quick buttons (empty options,
  // rclone handles all OAuth). Otherwise `type`/`options` come from the
  // advanced-mode dynamic form — same call, same code path either way
  // (see docs/cloud-sync-rclone-plan.md step 7).
  ipcMain.handle('cloud:connectProvider', async (_evt, { name, providerKey, type, options }) => {
    await ensureDaemonStarted()
    const resolvedType = providerKey ? QUICK_PROVIDERS[providerKey] : type
    if (!resolvedType) throw new Error('Unknown cloud provider.')
    return rcCall('config/create', { name, type: resolvedType, parameters: options || {} })
  })

  ipcMain.handle('cloud:disconnectRemote', async (_evt, { name }) => {
    await ensureDaemonStarted()
    return rcCall('config/delete', { name })
  })

  // Deletes a project's entire remote folder (`operations/purge`,
  // recursive) — used when the user chooses "delete everything" while
  // disconnecting an account, NOT an automatic side effect of disconnect
  // itself (see CloudSyncButton.vue confirmDisconnect).
  ipcMain.handle('cloud:purgePath', async (_evt, { remote, remotePath }) => {
    await ensureDaemonStarted()
    return rcCall('operations/purge', { fs: `${remote}:`, remote: remotePath })
  })

  ipcMain.handle('cloud:readSyncState', async (_evt, { rootPath }) => {
    return readSyncState(rootPath)
  })

  // Push (local -> remote). `sync/sync` (not `sync/copy`) — a file
  // deleted locally must also disappear on the cloud, not just
  // adds/edits (user feedback 2026-08-17). rclone already only
  // retransfers changed/new files on its own (checksum/date diff);
  // `sync` only adds deleting surplus destination files vs `copy`.
  // `cloudsync.json` is rewritten BEFORE the sync (so included in THIS
  // push) — it carries the "last sync" state, readable by any machine
  // after a pull because it's part of the synced content, not just this
  // machine's local `project.json`. `_async: true` returns a `jobid`
  // immediately to poll via cloud:jobStatus rather than blocking the IPC
  // handler until the transfer finishes.
  ipcMain.handle('cloud:push', async (_evt, { rootPath, remote, remotePath }) => {
    await ensureDaemonStarted()
    const state = writeSyncState(rootPath)
    const res = await rcCall('sync/sync', {
      srcFs: rootPath,
      dstFs: `${remote}:${remotePath}`,
      _async: true,
    })
    return { ...res, state }
  })

  // Pull (remote -> local), same `sync/sync` reasoning as push — a file
  // deleted on the cloud must also disappear locally. The renderer MUST
  // have shown and confirmed the overwrite warning before calling this
  // channel — nothing enforces that on the main-process side, the same
  // responsibility split as other destructive actions in this project
  // (see deleteChapter in project.js).
  ipcMain.handle('cloud:pull', async (_evt, { rootPath, remote, remotePath }) => {
    await ensureDaemonStarted()
    return rcCall('sync/sync', { srcFs: `${remote}:${remotePath}`, dstFs: rootPath, _async: true })
  })

  ipcMain.handle('cloud:jobStatus', async (_evt, { jobid }) => {
    await ensureDaemonStarted()
    const [status, stats] = await Promise.all([
      rcCall('job/status', { jobid }),
      rcCall('core/stats', { group: `job/${jobid}` }),
    ])
    return { status, stats }
  })
}
