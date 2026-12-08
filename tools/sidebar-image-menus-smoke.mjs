/** Real runtime regression for desktop image actions and sidebar tab menus.
 * Capability and application queries reach the host; only OS launches are intercepted. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { dismissInitialWelcome, handleOnboarding, offlineModelPatch } from './dsh-ui-helpers.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'C:/Users/Turing_ICE/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const dshBin = process.env.DSH_DESKTOP_DSH_BIN || join(process.env.APPDATA, 'npm/node_modules/@deepseek-ai/dsh/lib/bin.js')
const root = await mkdtemp(resolve('src-tauri/target/image-preview-smoke-'))
const home = join(root, 'home'), workspace = join(root, 'workspace'), probe = join(root, 'probe')
await Promise.all([home, workspace, probe].map(path => mkdir(path)))
const filename = '示例 # 图.png', imagePath = join(workspace, filename)
await writeFile(imagePath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM1sAAAAASUVORK5CYII=', 'base64'))
await writeFile(join(workspace, 'notes.md'), '# Images\n\n![Local](' + encodeURIComponent(filename) + ')\n\n![Web](https://image-menu.test/image.png)\n')
await writeFile(join(workspace, 'first.txt'), 'first\n')
await writeFile(join(workspace, 'second.txt'), 'second\n')
await writeFile(join(home, 'settings.yaml'), 'desktop-appearance:\n  ui: desktop\n  animation: off\n')
await writeFile(join(probe, 'package.json'), JSON.stringify({ name: '@dsh-desktop/sidebar-menu-smoke', type: 'module', main: 'index.js', exports: { '.': './index.js', './client': './client.js' }, dsh: { client: { platform: 'web', inject: ['@deepseek-ai/dsh-client-ui-sidebar-right', '@dsh-desktop/file-editor'] } } }))
await writeFile(join(probe, 'index.js'), 'export function apply() {}\n')
await writeFile(join(probe, 'client.js'), `window.__ModuleLoader__.load({id:'@dsh-desktop/sidebar-menu-smoke',factory:require=>({inject:['sessions','workspaces','uiWorkspace','sidebarRight','remote','slots'],apply(ctx){
  window.__MENU_SMOKE__=ctx
  ctx.slots.inject('sidebar.right.tab.menu.item',()=>ctx.slots.register({name:'sidebar.right.tab.menu.item',id:'menu-smoke-extension',inject:sessionId=>({sessionId})},
    ({tab,sessionId})=>tab.contentId?.endsWith('second.txt')?require('react').createElement('button',{type:'button',role:'menuitem','data-menu-smoke-extension':sessionId},'Extension'):null))
}})})`)
const patch = (await readFile('dsh-plugin/desktop-notify.patch.yml', 'utf8')).replace(/name: \.\/([^\s]+)/g, (_, file) => 'name: ' + pathToFileURL(resolve('dsh-plugin', file)).href)
  + offlineModelPatch + '\n- insert:\n    - id: sidebar-menu-smoke\n      name: ' + pathToFileURL(join(probe, 'index.js')).href + '\n'
await writeFile(join(root, 'patch.yml'), patch)

let child, browser, page, output = ''
const report = { root, checks: [] }, sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const pass = name => { report.checks.push(name); console.log('PASS: ' + name) }
try {
  child = spawn(process.execPath, ['--import', pathToFileURL(resolve('dsh-plugin/plugin-control/prepare-boot.mjs')).href,
    dshBin, 'web', '--patch', join(root, 'patch.yml'), '--no-open', '--port', '0'], {
    cwd: workspace, windowsHide: true, env: { ...process.env, DSH_HOME: home, DSH_DESKTOP_DSH_BIN: dshBin,
      DSH_DESKTOP_CHANGES_DIR: join(root, 'changes'), DSH_UI_SMOKE_KEY: 'offline-fixture' }, stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout.on('data', data => { output += data }); child.stderr.on('data', data => { output += data })
  let url
  for (let i = 0; i < 400; i++) { url = output.match(/dsh web: (http:\/\/[^\s\u001b]+)/)?.[1]; if (url) break; if (child.exitCode !== null) throw Error(output); await sleep(100) }
  assert.ok(url, 'isolated host starts')
  browser = await chromium.launch({ headless: true, channel: 'msedge' })
  page = await browser.newPage({ viewport: { width: 1500, height: 950 } })
  const errors = [], launches = [], queries = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    if (/\/api\/(desktopFiles\/(canOpen|applications)|session\/(canOpenWorkspacePath|workspacePathApplications))$/.test(response.url())) queries.push(response.url())
  })
  for (const endpoint of ['desktopFiles/open', 'session/openWorkspacePath']) {
    await page.route('**/api/' + endpoint, async route => {
      const { rpcId, payload } = route.request().postDataJSON()
      launches.push({ endpoint, ...payload.args.request })
      await route.fulfill({ json: { type: 'server-response', rpcId, result: { ok: true, value: { opened: true } } } })
    })
  }
  await page.route('https://image-menu.test/image.png', route => route.fulfill({ contentType: 'image/png', path: imagePath }))
  await page.goto(url)
  await handleOnboarding(page)
  await page.waitForFunction(() => Boolean(window.__MENU_SMOKE__), undefined, { timeout: 40000 })
  await dismissInitialWelcome(page)
  const sessionId = await page.evaluate(async workspace => {
    const ctx = window.__MENU_SMOKE__, work = await ctx.workspaces.create({ path: workspace })
    const id = await ctx.sessions.create({ workspaceId: work.workspaceId })
    await ctx.uiWorkspace.openSession(id)
    return id
  }, workspace)
  const open = name => page.evaluate(({ sessionId, name }) => window.__MENU_SMOKE__.sidebarRight.openResource(
    'dsh-resource://file/session/' + sessionId + '/' + encodeURIComponent(name)), { sessionId, name })
  const active = () => page.evaluate(() => window.__MENU_SMOKE__.sidebarRight.active()?.id)
  const tabs = () => page.evaluate(id => window.__MENU_SMOKE__.sidebarRight.tabsIn(id).map(tab => tab.id), sessionId)
  const tab = id => page.locator('[data-sidebar-right-session]:not([hidden]) [data-dockkit-tab="' + id + '"]:visible')
  await open('notes.md')
  const notesTab = await active()
  const image = page.locator('[data-document-markdown]:visible img[alt="Local"]')
  await image.waitFor()
  await page.evaluate(sessionId => {
    const ctx = window.__MENU_SMOKE__
    document.documentElement.removeAttribute('data-dsh-browser')
    const handle = ctx.slots.entriesOfSlot('rightbar.session')[0].store
    ctx.slots.resolveStore(handle, { key: sessionId, ctx: ctx.sessions.scope(sessionId) }).actions.setMode(sessionId, 'push')
    ctx.slots.entriesOfSlot('root')[0].store.create().actions.setRightbar(640)
  }, sessionId)
  const modern = await page.evaluate(() => Boolean(window.__MENU_SMOKE__.get('remote.desktopFiles')))
  const imageMenu = page.locator('.dshMarkdownImageMenu:not([data-dsh-ghost])')
  const imageItem = name => imageMenu.getByRole('menuitem', { name, exact: true })
  await image.click({ button: 'right' })
  await imageItem('打开所在位置').and(page.locator(':enabled')).waitFor()
  await imageItem('打开...').hover()
  const application = page.getByRole('menuitem', { name: '画图', exact: true })
  await application.waitFor()
  await application.click()
  await page.waitForFunction(() => !document.querySelector('.dshMarkdownImageMenu:not([data-dsh-ghost])'))
  await image.click({ button: 'right' })
  await imageItem('打开所在位置').and(page.locator(':enabled')).click()
  assert.equal(launches.length, 2)
  assert.equal(launches[0].endpoint, modern ? 'desktopFiles/open' : 'session/openWorkspacePath')
  assert.equal(resolve(launches[0].path), imagePath)
  assert.ok(launches[0].application)
  assert.equal(resolve(launches[1].path), imagePath)
  assert.equal(launches[1].action, 'reveal')
  assert.ok(queries.some(url => url.endsWith(modern ? '/desktopFiles/canOpen' : '/session/canOpenWorkspacePath')))
  assert.ok(queries.some(url => url.endsWith(modern ? '/desktopFiles/applications' : '/session/workspacePathApplications')))
  pass('real host capability and application discovery enable image Open and Reveal; both send the correct file')
  await page.locator('[data-document-markdown]:visible img[alt="Web"]').click({ button: 'right' })
  assert.equal(await imageItem('打开...').isDisabled(), true)
  assert.equal(await imageItem('打开所在位置').isDisabled(), true)
  await page.keyboard.press('Escape')
  pass('web images retain disabled native file actions')

  await open('first.txt')
  const first = await active()
  await open('second.txt')
  const second = await active()
  const menu = page.locator('.dshSidebarTabMenu:not([data-dsh-ghost])')
  const item = name => menu.getByRole('menuitem', { name, exact: true })
  await tab(first).click({ button: 'right' })
  await menu.waitFor()
  assert.deepEqual(await menu.getByRole('menuitem').allTextContents(), ['关闭该标签', '关闭其他标签', '关闭所有标签'])
  assert.equal(await page.locator('[role="menu"]:visible').count(), 1)
  const bounds = await menu.boundingBox(), trigger = await tab(first).boundingBox()
  assert.ok(Math.abs(bounds.x - (trigger.x + trigger.width / 2)) < 2)
  await item('关闭该标签').click()
  await tab(first).waitFor({ state: 'detached' })
  assert.equal(await active(), second)
  await tab(second).click({ button: 'right' })
  const extension = menu.locator('[data-menu-smoke-extension]')
  await extension.waitFor()
  assert.equal(await extension.getAttribute('data-menu-smoke-extension'), sessionId)
  await page.keyboard.press('Escape')
  await tab(notesTab).press('Shift+F10')
  await item('关闭该标签').and(page.locator(':focus')).waitFor()
  await page.keyboard.press('ArrowDown')
  await item('关闭其他标签').and(page.locator(':focus')).waitFor()
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await tab(notesTab).evaluate(node => node === document.activeElement), true)
  await tab(notesTab).click({ button: 'right' })
  await item('关闭其他标签').click()
  await tab(second).waitFor({ state: 'detached' })
  assert.deepEqual(await tabs(), [notesTab])
  pass('inactive tab right-click, cursor position, three close commands and keyboard navigation work')

  const edit = async (name, value) => {
    await open(name)
    const editor = page.locator('.dshFileEditor:visible[aria-busy="false"] .cm-content[contenteditable="true"]')
    await editor.click(); await page.keyboard.press('Control+a'); await page.keyboard.insertText(value)
    const id = await active()
    await tab(id).locator('.dshFileEditor__dirty').waitFor()
    return id
  }
  const dirtyFirst = await edit('first.txt', 'first modified')
  const dirtySecond = await edit('second.txt', 'second modified')
  await tab(dirtyFirst).click({ button: 'right' })
  await item('关闭所有标签').click()
  const dialog = page.getByRole('dialog'), pending = dialog.locator('.dshFileEditor__closeName')
  await pending.waitFor()
  assert.equal(await pending.textContent(), 'first.txt')
  await dialog.getByRole('button', { name: '不保存', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.dshFileEditor__closeName')?.textContent === 'second.txt')
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  assert.deepEqual(await tabs(), [dirtySecond])
  await tab(dirtySecond).click({ button: 'right' })
  assert.equal(await item('关闭其他标签').isDisabled(), true)
  await item('关闭所有标签').click()
  await dialog.getByRole('button', { name: '保存并关闭', exact: true }).click()
  await tab(dirtySecond).waitFor({ state: 'detached' })
  assert.deepEqual(await tabs(), [])
  assert.equal(await readFile(join(workspace, 'first.txt'), 'utf8'), 'first\n')
  assert.equal(await readFile(join(workspace, 'second.txt'), 'utf8'), 'second modified')
  pass('close all preserves unsaved-file prompts, cancellation and save')
  assert.deepEqual(errors, [])
  report.ok = true
} catch (error) {
  report.error = error.stack
  if (page) {
    await page.screenshot({ path: join(root, 'failure.png') }).catch(() => {})
    await writeFile(join(root, 'failure.txt'), await page.locator('body').innerText().catch(() => ''))
  }
  throw error
} finally {
  await writeFile(join(root, 'host.log'), output)
  await writeFile(join(root, 'report.json'), JSON.stringify(report, null, 2))
  await browser?.close()
  if (child && child.exitCode === null) { child.kill(); await sleep(500) }
  console.log(JSON.stringify(report, null, 2))
}
