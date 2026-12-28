// Verify real WebView2 memory targets across tray/minimize/restore transitions.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, copyFile, readFile, writeFile } from 'node:fs/promises'
import { resolve, join, dirname } from 'node:path'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { handleOnboarding } from './dsh-ui-helpers.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'C:/Users/Turing_ICE/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const root = await mkdtemp(resolve('src-tauri/target/diagnostics-'))
const home = join(root, 'home'), exe = join(root, 'memory-smoke.exe')
await mkdir(home)
await copyFile(resolve(process.env.DSH_MEMORY_SMOKE_EXE || 'src-tauri/target/debug/deepseek-harness-desktop.exe'), exe)
for (const [source, destination] of Object.entries(JSON.parse(await readFile('src-tauri/tauri.conf.json', 'utf8')).bundle.resources)) {
  const path = join(root, destination); await mkdir(dirname(path), { recursive: true }); await copyFile(resolve('src-tauri', source), path)
}
const server = createServer()
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port
await new Promise(resolve => server.close(resolve))
const report = { checks: [], levels: [] }, sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
let child, browser, page, sequence = 0
async function until(fn, label, timeout = 60000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (child?.exitCode !== null) throw Error('desktop exited: ' + label)
    try { const value = await fn(); if (value) return value } catch (error) {
      if (!['ENOENT', 'ECONNREFUSED'].includes(error.code) && !(error instanceof SyntaxError)) throw error
    }
    await sleep(100)
  }
  throw Error('timeout: ' + label)
}
async function command(action) {
  const current = ++sequence
  await writeFile(join(root, 'command.json'), JSON.stringify({ sequence: current, action }))
  await until(async () => JSON.parse(await readFile(join(root, 'state.json'), 'utf8')).command === current, action)
  return current
}
async function level(expected, label) {
  const current = await command('memory-target')
  const result = await until(async () => {
    const value = JSON.parse(await readFile(join(root, 'memory-target.json'), 'utf8'))
    return value.sequence === current ? value : null
  }, label)
  assert.equal(result.error, undefined)
  assert.equal(result.level, expected, label)
  report.levels.push({ label, level: result.level })
  console.log('PASS: ' + label)
}
try {
  child = spawn(exe, [], { cwd: root, windowsHide: true, stdio: 'ignore', env: {
    ...process.env, DSH_HOME: home, DSH_DESKTOP_SMOKE_DIR: root,
    DSH_DESKTOP_DSH: process.env.DSH_DESKTOP_DSH_BIN || join(process.env.APPDATA, 'npm/node_modules/@deepseek-ai/dsh/lib/bin.js'),
    DSH_DESKTOP_NODE: process.execPath, DSH_UI_SMOKE_KEY: 'offline-fixture', DSH_DESKTOP_WEBVIEW_RESTORE: '0',
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port,
  } })
  await until(async () => {
    try { browser = await chromium.connectOverCDP('http://127.0.0.1:' + port); return browser } catch { return null }
  }, 'WebView2 debugging')
  page = await until(() => browser.contexts().flatMap(ctx => ctx.pages()).find(page => page.url().startsWith('http://127.0.0.1:')), 'DSH page', 180000)
  await handleOnboarding(page)
  await page.waitForFunction(() => window.__DSH_SMOKE_CONTEXT__?.sessions.list.getSnapshot().phase === 'ready', undefined, { timeout: 60000 })
  const draft = page.locator('[contenteditable="true"]').last()
  await draft.fill('Keep this unsent draft through background trimming')
  await page.evaluate(() => { window.__MEMORY_LIFETIME__ = crypto.randomUUID() })
  const identity = await page.evaluate(() => __MEMORY_LIFETIME__)
  await level(0, 'visible WebView uses NORMAL')
  for (const action of ['close', 'minimize', 'enter']) {
    await command(action)
    await sleep(300)
    await level(1, action + ' switches to LOW')
    await command('show')
    await sleep(300)
    await level(0, action + ' restore switches to NORMAL')
    assert.equal(await page.evaluate(() => __MEMORY_LIFETIME__), identity, 'document stays alive')
    assert.equal(await draft.innerText(), 'Keep this unsent draft through background trimming')
  }
  report.checks.push('native target getter confirms all transitions', 'same document and unsent draft survive all transitions')
  await writeFile(join(root, 'command.json'), JSON.stringify({ sequence: ++sequence, action: 'quit' }))
  await until(() => child.exitCode !== null, 'desktop exit').catch(error => {
    if (child.exitCode === null) throw error
  })
} catch (error) {
  report.error = error.stack
  throw error
} finally {
  await writeFile(join(root, 'memory-report.json'), JSON.stringify(report, null, 2))
  await browser?.close().catch(() => {})
  if (child?.exitCode === null) try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }) } catch {}
  console.log('Report: ' + join(root, 'memory-report.json'))
}
