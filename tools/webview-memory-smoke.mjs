// Real React, Chromium observers, native find, image decoding and URL lifetimes.
// Uses an isolated DSH profile; sends no model requests and edits no user data.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { offlineModelPatch } from './dsh-ui-helpers.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'C:/Users/Turing_ICE/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const bin = process.env.DSH_DESKTOP_DSH_BIN || join(process.env.APPDATA, 'npm/node_modules/@deepseek-ai/dsh/lib/bin.js')
const root = await mkdtemp(resolve('src-tauri/target/conversation-perf-'))
const home = join(root, 'home'), probe = join(root, 'probe')
await mkdir(home); await mkdir(probe)
await writeFile(join(probe, 'package.json'), JSON.stringify({ name: '@dsh-desktop/memory-smoke', type: 'module', main: 'index.js',
  exports: { '.': './index.js', './client': './client.js' }, dsh: { client: { platform: 'web' } } }))
await writeFile(join(probe, 'index.js'), 'export function apply() {}')
await writeFile(join(probe, 'client.js'), `window.__ModuleLoader__.load({id:'@dsh-desktop/memory-smoke',factory:require=>({
  inject:['slots'],apply(ctx){window.__MEMORY_SMOKE__={ctx,require,React:require('react'),createRoot:require('react-dom/client').createRoot}}
})})`)
const patch = (await readFile('dsh-plugin/desktop-notify.patch.yml', 'utf8'))
  .replace(/name: \.\/([^\s]+)/g, (_, file) => 'name: ' + pathToFileURL(resolve('dsh-plugin', file)).href)
  + offlineModelPatch + '\n- insert:\n    - id: desktop-memory-smoke\n      name: ' + pathToFileURL(join(probe, 'index.js')).href + '\n'
await writeFile(join(root, 'patch.yml'), patch)
const source = await readFile(process.env.VIEWPORT_SOURCE || 'dsh-plugin/ui-client/client.js', 'utf8')
const baseline = !!process.env.VIEWPORT_BASELINE
const attachmentSource = await readFile(createRequire(bin).resolve('@deepseek-ai/dsh-client-ui-attachment/client'), 'utf8')
const viewport = source.slice(source.indexOf('    function bindTranscriptViewport'), source.indexOf('    /** Keep all conversation views'))
const images = source.slice(source.indexOf('    async function imageDisplayBlob'), source.indexOf('    function BackgroundSettings'))
const report = { baseline, checks: [], samples: {}, errors: [] }
const pass = name => { report.checks.push(name); console.log('PASS: ' + name) }
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
let child, browser, page, output = ''
try {
  child = spawn(process.execPath, [bin, 'web', '--patch', join(root, 'patch.yml'), '--no-open', '--port', '0'], {
    cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, DSH_HOME: home, DSH_DESKTOP_DSH_BIN: bin, DSH_UI_SMOKE_KEY: 'offline-fixture' },
  })
  child.stdout.on('data', data => { output += data }); child.stderr.on('data', data => { output += data })
  let url
  for (let i = 0; i < 600 && !url; i++) {
    url = output.match(/dsh web: (http:\/\/[^\s\u001b]+)/)?.[1]
    if (child.exitCode !== null) throw Error('DSH exited: ' + output.slice(-2000))
    if (!url) await sleep(100)
  }
  assert.ok(url, 'isolated backend became ready')
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  report.browser = browser.version()
  page = await browser.newPage({ viewport: { width: 1280, height: 850 } })
  page.on('pageerror', error => report.errors.push(error.message))
  await page.goto(url)
  await page.waitForFunction(() => !!window.__MEMORY_SMOKE__)
  await page.evaluate(({ viewport, images }) => {
    const { React, createRoot, require } = __MEMORY_SMOKE__, h = React.createElement
    const bind = Function('React', 'require', viewport + ';return bindTranscriptViewport')(React, require)
    window.__IMAGE_MEMORY__ = Function('t', images + ';return {imageDisplayBlob,imageDataBlob,imageDataURL,bindImagePreviews}')(text => text)
    const host = document.createElement('div')
    host.id = 'memory-fixture'
    host.setAttribute('data-conversation-region', 'chat')
    host.style.cssText = 'position:fixed;inset:50px 40px 40px;overflow:auto;background:white;color:black;z-index:2147483600;font:14px/20px monospace;user-select:text'
    document.body.append(host)
    const metrics = { mounts: 0, selectionReads: 0 }
    const nativeSelection = window.getSelection
    window.getSelection = function () { metrics.selectionReads++; return nativeSelection.call(window) }
    function Body({ node }) {
      const [opened, setOpened] = React.useState(false)
      React.useLayoutEffect(() => { metrics.mounts++ }, [])
      return h('article', { 'data-memory-rich': node.id },
        h('button', { onClick: () => setOpened(!opened) }, opened ? 'expanded' : 'expand'),
        h('p', null, 'unique-memory-' + node.id + (node.data.revision || '')),
        h('pre', { style: { whiteSpace: 'pre-wrap' } }, ...Array.from({ length: 160 }, (_, i) => h('span', { key: i }, 'const value' + i + ' = 123; '))),
        opened ? h('p', null, 'preserved disclosure') : null)
    }
    const original = { options: { name: 'conversation.chat.node', key: 'assistant-step', priority: 100 }, component: Body }
    let wrapper, cleanup
    const slots = {
      inject(_slot, fn) { cleanup = fn() }, entries() { return [original] }, subscribe() { return () => {} },
      register(_options, component) { wrapper = component; return () => {} },
    }
    bind({ slots })
    function sessionNodes(session) {
      const nodes = Array.from({ length: 160 }, (_, i) => ({ id: String(i), key: String(i), kind: 'assistant-step', data: {
        finalNode: { seq: i }, status: 'completed', blocks: [{ kind: 'text', text: 'unique-memory-' + i + '\n' + session + '\n'
          + Array.from({ length: 160 }, (_, j) => 'const value' + j + ' = 123; ').join('') }],
      } }))
      nodes.push({ id: 'stream', key: 'stream', kind: 'assistant-step', data: { status: 'running' } })
      return nodes
    }
    const sessions = { A: sessionNodes('session-A'), B: sessionNodes('session-B') }
    let active = 'A'
    const reactRoot = createRoot(host)
    function render() { reactRoot.render(h('div', { key: active }, ...sessions[active].map(node => h('section', { key: node.id, 'data-memory-row': node.id }, h(wrapper, { node, sessionId: active }))))) }
    function switchTo(session) {
      metrics.mounts = 0
      metrics.selectionReads = 0
      const start = performance.now()
      require('react-dom').flushSync(() => { active = session; render() })
      return { session, commitMs: performance.now() - start, commitMounts: metrics.mounts, selectionReads: metrics.selectionReads, start }
    }
    const initial = switchTo('A')
    window.__MEMORY_FIXTURE__ = { host, get nodes() { return sessions[active] }, metrics, initial, render, switchTo,
      stop() { reactRoot.unmount(); cleanup(); host.remove(); window.getSelection = nativeSelection } }
  }, { viewport, images })
  await page.waitForFunction(() => document.querySelectorAll('#memory-fixture [data-dsh-chat-viewport="placeholder"]').length > 140)
  const counts = () => page.evaluate(() => ({ nodes: document.querySelectorAll('#memory-fixture *').length,
    rich: document.querySelectorAll('#memory-fixture [data-memory-rich]').length, height: __MEMORY_FIXTURE__.host.scrollHeight }))
  report.samples.virtualized = await counts()
  report.samples.initial = await page.evaluate(() => ({ ...__MEMORY_FIXTURE__.initial, totalMounts: __MEMORY_FIXTURE__.metrics.mounts }))
  if (!baseline) assert.ok(report.samples.initial.totalMounts < 12, 'initial mount must not render every settled body')
  assert.ok(report.samples.virtualized.rich < 12)
  assert.ok(await page.locator('[data-memory-rich="stream"]').count(), 'offscreen streaming body stays alive')
  pass('160 completed bodies retire outside the viewport; streaming body stays resident')

  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true })))
  await page.waitForFunction(() => document.querySelectorAll('#memory-fixture [data-memory-rich]').length === 161)
  report.samples.expandedForSearch = await counts()
  assert.ok(report.samples.virtualized.nodes < report.samples.expandedForSearch.nodes / 8, 'DOM reduction exceeds 87.5%')
  assert.equal(await page.evaluate(() => window.find('unique-memory-90')), true)
  pass('native find sees restored historical text')
  await page.evaluate(() => { getSelection().removeAllRanges(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  await page.waitForFunction(() => document.querySelectorAll('#memory-fixture [data-dsh-chat-viewport="placeholder"]').length > 140)
  assert.equal((await counts()).height, report.samples.expandedForSearch.height, 'measured placeholders preserve exact scroll geometry')
  pass('measured placeholders preserve exact scroll height')
  report.samples.switches = []
  for (const session of ['B', 'A', 'B', 'A']) {
    const sample = await page.evaluate(async session => {
      const fixture = __MEMORY_FIXTURE__, sample = fixture.switchTo(session)
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return { ...sample, frameMs: performance.now() - sample.start, frameMounts: fixture.metrics.mounts }
    }, session)
    await sleep(150)
    Object.assign(sample, await page.evaluate(() => ({ totalMounts: __MEMORY_FIXTURE__.metrics.mounts,
      height: __MEMORY_FIXTURE__.host.scrollHeight, rich: document.querySelectorAll('#memory-fixture [data-memory-rich]').length })))
    report.samples.switches.push(sample)
    if (!baseline) assert.ok(sample.totalMounts < 12, JSON.stringify(sample))
    if (!baseline) assert.equal(sample.selectionReads, 0, 'React commit must not query selection for every message')
    assert.ok(sample.rich < 12)
    if (session === 'A') assert.equal(sample.height, report.samples.expandedForSearch.height, 'revisiting a measured session reuses its height')
    if (!baseline) assert.ok(await page.locator('[data-memory-row="70"]').textContent().then(text => text.includes('session-' + session)), 'same node keys in different sessions keep their own text')
  }
  pass('cold and warm session switches mount only nearby bodies; cached heights and session isolation survive revisits')
  const beforeResize = await page.evaluate(() => __MEMORY_FIXTURE__.metrics.mounts)
  await page.setViewportSize({ width: 1050, height: 850 })
  await sleep(200)
  const resizeMounts = await page.evaluate(() => __MEMORY_FIXTURE__.metrics.mounts) - beforeResize
  report.samples.resizeMounts = resizeMounts
  if (!baseline) assert.ok(resizeMounts < 12, 'resize must not remount every historical body')
  await page.setViewportSize({ width: 1280, height: 850 })
  await sleep(100)
  const beforeRefresh = await page.evaluate(() => __MEMORY_FIXTURE__.metrics.mounts)
  await page.evaluate(() => {
    for (const node of __MEMORY_FIXTURE__.nodes) node.data = { ...node.data }
    __MEMORY_FIXTURE__.render()
  })
  await sleep(150)
  const refreshMounts = await page.evaluate(() => __MEMORY_FIXTURE__.metrics.mounts) - beforeRefresh
  report.samples.refreshMounts = refreshMounts
  if (!baseline) assert.equal(refreshMounts, 0, 'equivalent data objects must not remount distant bodies')
  pass('resizing and equivalent data updates avoid full transcript rehydration')
  await page.evaluate(() => {
    const node = __MEMORY_FIXTURE__.nodes.at(-1)
    node.data = { finalNode: { seq: 161 }, status: 'completed', blocks: [{ kind: 'text', text: 'finished stream' }] }
    __MEMORY_FIXTURE__.render()
  })
  await page.waitForFunction(() => !document.querySelector('[data-memory-rich="stream"]'))
  await page.evaluate(() => {
    const node = __MEMORY_FIXTURE__.nodes.at(-1)
    node.data = { ...node.data, status: 'running', revision: '-resumed' }
    __MEMORY_FIXTURE__.render()
  })
  await page.waitForFunction(() => document.querySelector('[data-memory-rich="stream"]')?.textContent.includes('-resumed'))
  pass('completed offscreen streams retire and resumed streams immediately restore their renderer')
  await page.locator('[data-memory-row="80"]').evaluate(node => node.scrollIntoView({ block: 'center' }))
  await page.locator('[data-memory-rich="80"]').waitFor()
  await page.locator('[data-memory-rich="80"] button').click()
  await page.evaluate(() => { __MEMORY_FIXTURE__.host.scrollTop = 0 })
  await page.waitForFunction(() => document.querySelectorAll('#memory-fixture [data-dsh-chat-viewport="placeholder"]').length > 130)
  assert.equal(await page.locator('[data-memory-rich="80"] button').innerText(), 'expanded')
  pass('scrolling remounts historical bodies and preserves interacted disclosure state')
  await page.locator('[data-memory-row="0"]').evaluate(node => node.scrollIntoView())
  const selected = await page.evaluate(() => {
    const body = document.querySelector('[data-memory-rich="0"]'), range = document.createRange()
    range.selectNodeContents(body); getSelection().removeAllRanges(); getSelection().addRange(range)
    __MEMORY_FIXTURE__.host.scrollTop = __MEMORY_FIXTURE__.host.scrollHeight
    return getSelection().toString()
  })
  assert.ok(selected.includes('unique-memory-0'), 'fixture selection contains the message text')
  await sleep(100)
  assert.equal(await page.evaluate(() => getSelection().toString()), selected)
  pass('scrolling preserves selected historical content')
  await page.evaluate(() => {
    getSelection().removeAllRanges()
    const node = __MEMORY_FIXTURE__.nodes[70]
    node.data = { ...node.data, revision: '-updated', blocks: [{ kind: 'text', text: 'unique-memory-70-updated' }] }; __MEMORY_FIXTURE__.render()
  })
  await page.waitForFunction(() => document.querySelector('[data-memory-row="70"]').textContent.includes('unique-memory-70-updated'))
  await page.evaluate(() => {
    const range = document.createRange(); range.selectNodeContents(__MEMORY_FIXTURE__.host)
    getSelection().addRange(range)
  })
  await page.waitForFunction(() => document.querySelectorAll('#memory-fixture [data-memory-rich]').length === 161)
  const copied = await page.evaluate(() => ({ text: getSelection().toString(), anchor: getSelection().anchorNode?.nodeName,
    focus: getSelection().focusNode?.nodeName, range: getSelection().rangeCount }))
  assert.ok(copied.text.includes('unique-memory-159'), JSON.stringify({ ...copied, text: copied.text.slice(-300) }))
  pass('retired messages refresh changed content; selection across placeholders restores copyable text')
  await page.evaluate(() => { getSelection().removeAllRanges(); __MEMORY_FIXTURE__.stop() })

  const dimensions = await page.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 3840; canvas.height = 2160
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#3578ab'; ctx.fillRect(0, 0, canvas.width, canvas.height)
    const original = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
    canvas.width = canvas.height = 1
    const resized = await __IMAGE_MEMORY__.imageDisplayBlob(original, 2560, 4 * 1024 * 1024)
    const thumb = await __IMAGE_MEMORY__.imageDisplayBlob(original, 480, 480 * 480)
    const a = await createImageBitmap(resized), b = await createImageBitmap(thumb)
    const result = { background: [a.width, a.height], thumbnail: [b.width, b.height], originalBytes: original.size, displayBytes: resized.size }
    a.close(); b.close()
    window.__MEMORY_IMAGE_ORIGINAL__ = original
    return result
  })
  report.samples.images = dimensions
  assert.deepEqual(dimensions.background, [2560, 1440])
  assert.deepEqual(dimensions.thumbnail, [480, 270])
  pass('4K static images decode to 2560px backgrounds and 480px display thumbnails')
  await page.evaluate(attachmentSource => {
    const original = URL.createObjectURL(__MEMORY_IMAGE_ORIGINAL__)
    const host = document.createElement('div'); host.id = 'memory-images'
    host.style.cssText = 'position:fixed;top:100px;left:100px;z-index:2147483600;background:white'
    document.body.append(host)
    const { React, createRoot, require } = __MEMORY_SMOKE__
    let factory, Gallery
    Function('window', attachmentSource)({ __ModuleLoader__: { load: entry => { factory = entry.factory } } })
    factory(require).apply({ slots: { registerFactory(_options, component) { Gallery = component }, inject() {} } })
    const reactRoot = createRoot(host)
    reactRoot.render(React.createElement(Gallery, { images: [{ attachment: {
      attachmentId: 'memory-original', name: 'original.png', width: 3840, height: 2160,
    } }], loadImage: async () => original, t: text => text }))
    const urls = new Set(), create = URL.createObjectURL, revoke = URL.revokeObjectURL
    URL.createObjectURL = blob => { const url = create.call(URL, blob); urls.add(url); return url }
    URL.revokeObjectURL = url => { urls.delete(url); return revoke.call(URL, url) }
    // The actual appearance plugin already owns the observer in this document.
    const stop = () => {}
    window.__THUMB_FIXTURE__ = { host, get image() { return host.querySelector('button[data-variant] img') }, original, urls, stop, restore() {
      reactRoot.unmount(); stop(); host.remove(); revoke.call(URL, original); URL.createObjectURL = create; URL.revokeObjectURL = revoke
    } }
  }, attachmentSource)
  await page.waitForFunction(() => __THUMB_FIXTURE__.image?.getAttribute('data-dsh-image-original') === __THUMB_FIXTURE__.original)
  const thumbnail = await page.evaluate(async () => {
    const { image, original } = __THUMB_FIXTURE__
    await image.decode()
    return { width: image.naturalWidth, marker: image.getAttribute('data-dsh-image-original'), original,
      originalSize: (await (await fetch(original)).blob()).size }
  })
  assert.equal(thumbnail.width, 480)
  assert.equal(thumbnail.marker, thumbnail.original)
  assert.equal(thumbnail.originalSize, await page.evaluate(() => __MEMORY_IMAGE_ORIGINAL__.size))
  await page.locator('#memory-images button[data-variant]').click()
  await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"][aria-modal="true"] img')]
    .some(image => image.src === __THUMB_FIXTURE__.original && image.naturalWidth === 3840))
  await page.keyboard.press('Escape')
  pass('native gallery opens the original 4K image after its thumbnail is replaced')
  await page.evaluate(() => __THUMB_FIXTURE__.host.remove())
  await page.waitForFunction(() => __THUMB_FIXTURE__.urls.size === 0)
  await page.evaluate(() => __THUMB_FIXTURE__.restore())
  pass('thumbnail replacement retains original bytes and releases URLs when removed')
  assert.deepEqual(report.errors, [])
} catch (error) {
  report.error = error.stack
  await page?.screenshot({ path: join(root, 'failure.png') }).catch(() => {})
  throw error
} finally {
  await writeFile(join(root, 'report.json'), JSON.stringify(report, null, 2))
  await writeFile(join(root, 'host.log'), output)
  await browser?.close()
  if (child?.exitCode === null) {
    try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }) } catch {}
  }
  console.log('Report: ' + join(root, 'report.json'))
}
