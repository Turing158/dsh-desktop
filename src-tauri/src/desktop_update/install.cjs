// Embedded in the native executable. Only the parent process supplies paths.
const fs = require('node:fs')
const { join, dirname, basename } = require('node:path')
const { spawn, spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')
const { once } = require('node:events')

const [stage, exe, expected, mode, parent, current, version] = process.argv.slice(1)
const root = dirname(exe)
const payload = join(stage, 'update.exe')
const backup = join(stage, 'previous')
const installer = mode === 'installer'
const destination = installer ? exe : singleDestination()

function singleDestination() {
  const name = basename(exe)
  const stem = name.replace(/\.exe$/i, '')
  const matches = [...stem.matchAll(/v(\d+\.\d+\.\d+)/gi)]
  if (!matches.length) return exe
  // Older updates could leave a stale version in the filename.
  const number = current.split(/[-+]/, 1)[0]
  const match = matches.find(item => item[1] === number) ?? matches[0]
  const start = match.index + 1
  const full = stem.startsWith(current, start) &&
    !/[a-z0-9.+]/i.test(stem[start + current.length] ?? '')
  const end = start + (full ? current.length : match[1].length)
  return join(root, name.slice(0, start) + version + name.slice(end))
}

const files = installer
  ? [basename(exe), 'dsh-plugin', 'runtime/installed.json', 'uninstall.exe']
  : [basename(exe)]

function verify() {
  const hash = createHash('sha256').update(fs.readFileSync(payload)).digest('hex')
  if (hash !== expected) throw Error('Invalid update package')
}

async function waitForExit() {
  for (let i = 0; i < 600; i++) {
    try { process.kill(Number(parent), 0) }
    catch (error) {
      if (error.code === 'ESRCH') return
      throw error
    }
    await delay(100)
  }
  throw Error('Desktop is still running')
}

function copyFiles(from, to) {
  for (const name of files) {
    const source = join(from, name)
    if (name === 'uninstall.exe' && !fs.existsSync(source)) continue
    fs.cpSync(source, join(to, name), { recursive: true })
  }
}

function install() {
  verify()
  if (!installer) {
    fs.renameSync(payload, exe)
    return
  }
  // NSIS requires /D to be last, absolute, and unquoted even with spaces.
  const result = spawnSync(payload, ['/S', '/D=' + root], {
    argv0: '"' + payload + '"', windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore',
  })
  if (result.status !== 0 || !fs.existsSync(exe)) throw Error('Installer failed')
}

async function restart(path) {
  const app = spawn(path, [], { cwd: root, stdio: 'ignore', detached: true })
  await once(app, 'spawn')
  app.unref()
}

async function apply() {
  let canRestart = false
  let rollback = false
  let created = false
  try {
    await waitForExit()
    canRestart = true
    copyFiles(root, backup)
    if (destination !== exe) {
      verify()
      fs.copyFileSync(payload, destination, fs.constants.COPYFILE_EXCL)
      created = true
      fs.unlinkSync(exe)
      rollback = true
    } else {
      rollback = true
      install()
    }
    await restart(destination)
    rollback = false
  } catch {
    if (rollback) {
      copyFiles(backup, root)
      rollback = false
    }
    if (created) fs.unlinkSync(destination)
    if (canRestart) await restart(exe)
    throw Error('Update failed')
  } finally {
    // Preserve the backup for recovery if restoring the previous files failed.
    if (!rollback) {
      try { fs.rmSync(stage, { recursive: true, force: true, maxRetries: 5 }) }
      catch { /* A locked staging file does not invalidate a successful install. */ }
    }
  }
}

verify()
if (destination !== exe && fs.existsSync(destination)) throw Error('Update destination exists')
if (installer && basename(exe).toLowerCase() !== 'deepseek-harness-desktop.exe') throw Error('Unexpected install path')
fs.writeFileSync(join(stage, 'ready'), '')
process.stdin.once('data', signal => {
  process.stdin.destroy()
  if (signal.toString() !== '1') return
  apply().catch(() => {
    const powershell = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
    spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-Command',
      "Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.MessageBox]::Show('软件更新未完成，请检查安装目录和磁盘空间后重试。', 'dsh desktop')"],
    { windowsHide: true, stdio: 'ignore' })
    process.exitCode = 1
  })
})
