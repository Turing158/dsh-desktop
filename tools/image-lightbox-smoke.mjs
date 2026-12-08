/** Exercise real pasted attachments and Markdown lightboxes in an isolated host. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { dismissInitialWelcome, handleOnboarding, offlineModelPatch, openDshSettings } from './dsh-ui-helpers.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'C:/Users/Turing_ICE/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const dshBin = process.env.DSH_DESKTOP_DSH_BIN || join(process.env.APPDATA, 'npm/node_modules/@deepseek-ai/dsh/lib/bin.js')
const root = await mkdtemp(resolve('src-tauri/target/image-preview-smoke-'))
const home = join(root, 'home'), workspace = join(root, 'workspace'), probe = join(root, 'probe')
await Promise.all([home, workspace, probe].map(path => mkdir(path)))
await writeFile(join(home, 'settings.yaml'), 'desktop-appearance:\n  ui: desktop\n  animation: off\n')
await writeFile(join(workspace, 'image.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><defs><pattern id="grid" width="100" height="100" patternUnits="userSpaceOnUse"><rect width="100" height="100" fill="#e4ecf5" stroke="#6a839f"/></pattern></defs><rect width="1600" height="1200" fill="url(#grid)"/><circle cx="800" cy="600" r="240" fill="#4176e6"/></svg>')
await writeFile(join(workspace, 'notes.md'), '# Image\n\n![Diagram](image.svg)\n\n' + 'Scrollable text.\n\n'.repeat(100))
await writeFile(join(probe, 'package.json'), JSON.stringify({ name: '@dsh-desktop/lightbox-smoke', type: 'module', main: 'index.js', exports: { '.': './index.js', './client': './client.js' }, dsh: { client: { platform: 'web', inject: ['@deepseek-ai/dsh-client-ui-sidebar-right'] } } }))
await writeFile(join(probe, 'index.js'), 'export function apply() {}\n')
await writeFile(join(probe, 'client.js'), `window.__ModuleLoader__.load({id:'@dsh-desktop/lightbox-smoke',factory:()=>({inject:['sessions','workspaces','uiWorkspace','sidebarRight','slots'],apply(ctx){window.__LIGHTBOX_SMOKE__=ctx}})})`)
const patch = (await readFile('dsh-plugin/desktop-notify.patch.yml', 'utf8')).replace(/name: \.\/([^\s]+)/g, (_, file) => 'name: ' + pathToFileURL(resolve('dsh-plugin', file)).href)
  + offlineModelPatch + '\n- insert:\n    - id: lightbox-smoke\n      name: ' + pathToFileURL(join(probe, 'index.js')).href + '\n'
await writeFile(join(root, 'patch.yml'), patch)
let child, browser, page, output = ''
const report = { root, checks: [] }, sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const pass = name => { report.checks.push(name); console.log('PASS: ' + name) }
try {
  child = spawn(process.execPath, [dshBin, 'web', '--patch', join(root, 'patch.yml'), '--no-open', '--port', '0'], {
    cwd: workspace, windowsHide: true, env: { ...process.env, DSH_HOME: home, DSH_DESKTOP_DSH_BIN: dshBin, DSH_UI_SMOKE_KEY: 'offline-fixture' }, stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout.on('data', data => { output += data }); child.stderr.on('data', data => { output += data })
  let url
  for (let i = 0; i < 400; i++) { url = output.match(/dsh web: (http:\/\/[^\s\u001b]+)/)?.[1]; if (url) break; if (child.exitCode !== null) throw Error(output); await sleep(100) }
  assert.ok(url, 'isolated host starts')
  browser = await chromium.launch({ headless: true, channel: 'msedge' })
  page = await browser.newPage({ viewport: { width: 1280, height: 840 }, permissions: ['clipboard-read', 'clipboard-write'] })
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error('Browser error:', error.message) })
  await page.goto(url)
  await handleOnboarding(page)
  await page.waitForFunction(() => Boolean(window.__LIGHTBOX_SMOKE__), undefined, { timeout: 40000 })
  await dismissInitialWelcome(page)
  const sessionId = await page.evaluate(async workspace => {
    const ctx = window.__LIGHTBOX_SMOKE__, work = await ctx.workspaces.create({ path: workspace })
    const id = await ctx.sessions.create({ workspaceId: work.workspaceId })
    await ctx.uiWorkspace.openSession(id)
    document.documentElement.removeAttribute('data-dsh-browser')
    return id
  }, workspace)
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 1600; canvas.height = 1200
    const paint = canvas.getContext('2d'); paint.fillStyle = '#4176e6'; paint.fillRect(0, 0, 1600, 1200)
    paint.fillStyle = '#fff'; paint.font = '96px sans-serif'; paint.fillText('Pasted image', 420, 600)
    const blob = await new Promise(resolve => canvas.toBlob(resolve))
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
  })
  const composer = page.locator('[contenteditable="true"][role="textbox"]').first()
  await composer.click()
  await page.keyboard.press('Control+V')
  const thumbnail = page.locator('[data-composer-card] button:has(> img), [class*="_imageItem"] > button:has(> img)').first()
  await thumbnail.waitFor()
  const viewer = page.locator('[data-dsh-image-zoom]:not([data-dsh-ghost])')
  const image = viewer.locator('img')
  const toolbar = viewer.getByRole('toolbar', { name: '图片缩放' })
  const zoom = async () => Number(await viewer.getAttribute('data-dsh-image-zoom'))
  const choose = async label => {
    await toolbar.getByRole('button', { name: '选择缩放比例', exact: true }).click()
    await page.locator('.dshTextMenu:not([data-dsh-ghost])').getByRole('menuitem', { name: label, exact: true }).click()
    assert.equal(await viewer.count(), 1)
  }
  async function checkZoom(entry) {
    await viewer.locator('[role="toolbar"]').waitFor()
    await page.waitForFunction(() => document.querySelector('[data-dsh-image-ready]'))
    const initial = await zoom()
    assert.ok(initial > 0 && initial < 1)
    const bounds = await viewer.boundingBox()
    const point = { x: bounds.x + bounds.width * .58, y: bounds.y + bounds.height * .55 }
    const wheel = async (delta, ctrl = false) => {
      await page.mouse.move(point.x, point.y)
      if (ctrl) await page.keyboard.down('Control')
      await page.mouse.wheel(0, delta)
      if (ctrl) await page.keyboard.up('Control')
      await page.waitForTimeout(80)
    }
    // At 100% both axes overflow, so anchoring can be verified without clamping.
    await choose('100%')
    const before = await image.boundingBox()
    await wheel(-20)
    const after = await image.boundingBox()
    assert.ok(await zoom() > 1)
    for (const [axis, size] of [['x', 'width'], ['y', 'height']]) {
      assert.ok(Math.abs((point[axis] - before[axis]) / before[size] - (point[axis] - after[axis]) / after[size]) < .002, 'wheel anchors image under cursor')
    }
    const enlarged = await zoom()
    await wheel(20)
    assert.ok(Math.abs(await zoom() - 1) < .0001)
    await wheel(-20, true)
    assert.ok(Math.abs(await zoom() - enlarged) < .0001, 'Ctrl+wheel does not zoom twice')
    assert.equal(await toolbar.getByRole('button', { name: '选择缩放比例' }).innerText(), Math.round(enlarged * 100) + '%')
    await toolbar.getByRole('button', { name: '放大', exact: true }).click()
    assert.ok(await zoom() > enlarged)
    await toolbar.getByRole('button', { name: '缩小', exact: true }).click()
    await choose('200%')
    const panBefore = await image.boundingBox()
    await page.mouse.move(point.x, point.y); await page.mouse.down()
    await page.mouse.move(point.x - 120, point.y - 80, { steps: 5 }); await page.mouse.up()
    const panAfter = await image.boundingBox()
    assert.ok(Math.abs(panAfter.x - panBefore.x + 120) < 2 && Math.abs(panAfter.y - panBefore.y + 80) < 2)
    assert.equal(await viewer.count(), 1, 'dragging never dismisses the viewer')
    await choose('400%'); await wheel(-100)
    assert.equal(await zoom(), 4)
    assert.ok(await toolbar.getByRole('button', { name: '放大', exact: true }).isDisabled())
    await choose('25%'); await wheel(100)
    assert.equal(await zoom(), .25)
    assert.ok(await toolbar.getByRole('button', { name: '缩小', exact: true }).isDisabled())
    await toolbar.getByRole('button', { name: '适应窗口', exact: true }).click()
    assert.ok(Math.abs(await zoom() - initial) < .0001)
    await page.setViewportSize({ width: 780, height: 520 })
    await page.waitForTimeout(80)
    assert.ok(await zoom() < initial, 'fit tracks viewport resize')
    const fitted = await image.boundingBox(), controls = await toolbar.boundingBox()
    assert.ok(fitted.x >= 0 && fitted.y >= 44 && fitted.x + fitted.width <= 780 && fitted.y + fitted.height <= 520)
    assert.ok(controls.x >= 0 && controls.x + controls.width <= 780)
    await page.setViewportSize({ width: 1280, height: 840 })
    await page.waitForTimeout(80)
    await image.click({ button: 'right' })
    await page.locator('[data-dsh-image-menu]').waitFor()
    await page.keyboard.press('Escape')
    assert.equal(await viewer.count(), 1)
    await toolbar.getByRole('button', { name: '选择缩放比例' }).click()
    await page.keyboard.press('Escape')
    assert.equal(await viewer.count(), 1, 'Escape closes the zoom menu first')
    // The upstream dialog must include the newly added controls in its focus trap.
    await toolbar.getByRole('button', { name: '适应窗口', exact: true }).focus()
    await page.keyboard.press('Tab')
    assert.ok(await viewer.evaluate(node => node.contains(document.activeElement)))
    await page.screenshot({ path: join(root, entry + '.png') })
    await viewer.getByRole('button', { name: /关闭.*预览/ }).click()
    await viewer.waitFor({ state: 'hidden' })
    pass(entry + ': anchored wheel, Ctrl+wheel, controls, limits, dragging, responsive fit, menus, focus and close')
  }
  await thumbnail.click()
  await checkZoom('pasted-attachment')
  await thumbnail.click()
  await viewer.waitFor()
  await choose('200%')
  await page.evaluate(() => document.documentElement.setAttribute('data-dsh-ui', 'vanilla'))
  await viewer.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.dshImageZoom').count(), 0)
  await page.evaluate(() => document.documentElement.setAttribute('data-dsh-ui', 'desktop'))
  await viewer.waitFor()
  assert.ok(await zoom() < 1, 'mode re-entry resets the view')
  await page.keyboard.press('Escape')
  await viewer.waitFor({ state: 'hidden' })
  pass('vanilla removes all controls and zoom styles; switching back and Escape remain functional')
  await openDshSettings(page)
  await page.getByRole('button', { name: '外观', exact: true }).click()
  await page.getByRole('button', { name: '深色', exact: true }).click()
  await page.waitForFunction(() => document.body.hasAttribute('data-ds-dark-theme'))
  await page.keyboard.press('Escape')
  await page.evaluate(id => window.__LIGHTBOX_SMOKE__.sidebarRight.openResource('dsh-resource://file/session/' + id + '/notes.md'), sessionId)
  const markdownImage = page.locator('[data-document-markdown]:visible img[alt="Diagram"]')
  await markdownImage.click({ button: 'right' })
  await page.locator('.dshMarkdownImageMenu:not([data-dsh-ghost])').getByRole('menuitem', { name: '查看', exact: true }).click()
  await checkZoom('markdown-viewer')
  // Opening the viewer again starts fitted; clicking its backdrop still dismisses it.
  await markdownImage.click({ button: 'right' })
  await page.locator('.dshMarkdownImageMenu:not([data-dsh-ghost])').getByRole('menuitem', { name: '查看', exact: true }).click()
  await viewer.waitFor()
  assert.ok(await zoom() < 1)
  await viewer.click({ position: { x: 8, y: 8 } })
  await viewer.waitFor({ state: 'hidden' })
  await markdownImage.evaluate(node => {
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(getComputedStyle(parent).overflowY)) {
        parent.setAttribute('data-lightbox-smoke-scroll', '')
        parent.scrollTop = 0
        return
      }
    }
    throw Error('Markdown scroll container missing')
  })
  const documentPort = page.locator('[data-lightbox-smoke-scroll]')
  await documentPort.hover()
  await page.mouse.wheel(0, 240)
  await page.waitForFunction(() => document.querySelector('[data-lightbox-smoke-scroll]')?.scrollTop > 0)
  await page.evaluate(id => window.__LIGHTBOX_SMOKE__.sidebarRight.openResource('dsh-resource://file/session/' + id + '/image.svg'), sessionId)
  const sidebarImage = page.locator('[data-image-preview]:visible img')
  await sidebarImage.waitFor()
  await page.waitForFunction(() => document.querySelector('[data-image-preview] img')?.naturalWidth === 1600)
  const sidebarFrame = page.locator('[data-document-zoom-frame]:has([data-image-preview]):visible')
  const sidebarZoom = () => sidebarFrame.evaluate(node => Number(node.style.getPropertyValue('--document-zoom')))
  const sidebarInitial = await sidebarZoom()
  await sidebarImage.hover()
  await page.mouse.wheel(0, -100)
  await page.waitForTimeout(200)
  assert.ok(await sidebarZoom() > sidebarInitial)
  await page.mouse.wheel(0, 100)
  await page.waitForTimeout(200)
  assert.ok(Math.abs(await sidebarZoom() - sidebarInitial) < .0001)
  assert.deepEqual(errors, [])
  pass('dark theme, reopen/reset, backdrop dismissal, normal Markdown scrolling and sidebar wheel zoom; no browser errors')
  report.ok = true
} catch (error) {
  report.error = error.stack
  if (page) console.error(await page.evaluate(() => ({ installed: window.__dshImageLightboxZoom,
    mode: document.documentElement.getAttribute('data-dsh-ui'),
    dialogs: [...document.querySelectorAll('[role="dialog"]')].map(node => node.outerHTML.slice(0, 3000)),
  })).catch(() => null))
  if (page) await page.screenshot({ path: join(root, 'failure.png') }).catch(() => {})
  throw error
} finally {
  await writeFile(join(root, 'host.log'), output)
  await writeFile(join(root, 'report.json'), JSON.stringify(report, null, 2))
  await browser?.close()
  if (child && child.exitCode === null) { child.kill(); await new Promise(resolve => child.once('exit', resolve)) }
  console.log('Report: ' + join(root, 'report.json'))
}
