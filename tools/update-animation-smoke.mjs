/** Render the otherwise empty update window, including unavailable/slow IPC.
 * Run: node tools/update-animation-smoke.mjs
 */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile, mkdtemp } from 'node:fs/promises'
import { resolve, join } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'C:/Users/Turing_ICE/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const root = await mkdtemp(resolve('src-tauri/target/update-animation-'))
const boot = await readFile('dsh-plugin/title-bar/boot.js', 'utf8')
const bridge = await readFile('dsh-plugin/ui-state/bridge.js', 'utf8')
const connectionNote = await readFile('dsh-plugin/ui-overlay/connection-note.js', 'utf8')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  for (const dark of [true, false]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('http://localhost/**', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><head><style>body{margin:0;background:${dark ? '#111' : '#f9fafb'}}</style></head><body ${dark ? 'data-ds-dark-theme' : ''}></body></html>` }))
    await page.goto('http://localhost')
    await page.evaluate(() => {
      window.__DSH_DESKTOP_BOOT_HOST__ = true
      window.__DSH_UI_BOOT__ = { windowGeneration: 1 }
      window.__TAURI__ = { core: { invoke: command => command === 'desktop_boot_context' ? new Promise(resolve => { window.resolveBootContext = resolve }) : Promise.resolve(false) } }
    })
    await page.addScriptTag({ content: boot })
    const loading = page.locator('#dsh-desktop-titlebar-boot-loading')
    assert.ok(await loading.isVisible(), 'pending IPC cannot leave an empty window')
    const rotation = () => loading.locator('.dshBoot__spinner').evaluate(node => getComputedStyle(node).transform)
    const before = await rotation()
    await page.waitForTimeout(150)
    assert.notEqual(await rotation(), before, 'the update ring moves even with reduced motion enabled')
    await page.screenshot({ path: join(root, `pending-${dark ? 'dark' : 'light'}.png`) })
    const expectedPalette = { dark, background: dark ? 'rgb(27, 27, 28)' : 'rgb(249, 250, 251)',
      foreground: dark ? 'rgb(249, 250, 251)' : 'rgb(15, 17, 21)', border: 'rgb(90, 90, 90)',
      contentBackground: dark ? 'rgb(18, 18, 18)' : 'rgb(255, 255, 255)',
      secondaryForeground: dark ? 'rgb(170, 172, 178)' : 'rgb(92, 96, 104)' }
    const palette = await page.evaluate(expected => {
      const bar = document.createElement('div')
      bar.className = 'dshTb'
      bar.innerHTML = '<span class="dshTb__wordmark">dsh</span>'
      bar.style.cssText = 'position:fixed;visibility:hidden;background-color:' + (expected.dark ? '#000' : '#fff')
        + ';background-image:linear-gradient(#8882,#8882);border-bottom:1px solid #222;'
      for (const [token, color] of Object.entries({ '--dsw-specific-sidebar-fill': expected.background,
        '--dsw-alias-bg-base': expected.contentBackground, '--dsw-alias-label-primary': expected.foreground,
        '--dsw-alias-label-secondary': expected.secondaryForeground, '--dsw-alias-border-l2': expected.border })) bar.style.setProperty(token, color)
      document.body.append(bar)
      const palette = window.__DSH_DESKTOP_BOOT__.capturePalette()
      if (bar.children.length !== 1) throw new Error('palette capture leaked its color probe')
      bar.remove()
      return palette
    }, expectedPalette)
    assert.deepEqual(palette, expectedPalette, 'capture uses theme tokens rather than the background-image canvas')
    await page.evaluate(palette => window.resolveBootContext({ local: false, updating: true, restoring: true, palette }), palette)
    await page.waitForFunction(() => document.querySelector('.dshBoot__loadingLabel')?.textContent === '正在更新 dsh…')
    assert.equal(await loading.evaluate(node => getComputedStyle(node).backgroundColor), palette.contentBackground)
    assert.equal(await loading.evaluate(node => getComputedStyle(node).color), palette.foreground)
    assert.equal(await loading.locator('.dshBoot__loadingHint').evaluate(node => getComputedStyle(node).color), palette.secondaryForeground)
    assert.equal(await page.locator('#dsh-desktop-titlebar-boot').evaluate(node => getComputedStyle(node).backgroundColor), palette.background)
    await page.screenshot({ path: join(root, `updating-${dark ? 'dark' : 'light'}.png`) })
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-dsh-titlebar', '')
      document.dispatchEvent(new Event('dsh-desktop:titlebar-ready'))
    })
    assert.ok(await loading.isVisible(), 'a ready title bar cannot remove pending restoration feedback')
    // Exercise the actual state bridge after the real title bar has mounted.
    await page.addScriptTag({ content: bridge })
    let probeStatus = 503, probes = 0
    await page.route('http://localhost/api/__dsh-desktop/connection-note', route => {
      probes++
      return route.fulfill({ status: probeStatus, body: '' })
    })
    await page.addScriptTag({ content: connectionNote })
    const connectionBanner = page.locator('#dsh-connection-note')
    await connectionBanner.waitFor({ state: 'visible' })
    const probesBeforeUpdate = probes
    await page.evaluate(async () => {
      window.__DSH_UI_STATE__.registerRestartAdapter(() => ({ capture: async () => ({ page: { kind: 'dsh' } }) }))
      await window.__DSH_UI_STATE__.prepareRemoteApply('0.2.0', '正在保存界面并更新 dsh…')
    })
    assert.equal(await loading.count(), 0, 'the state overlay takes over without stacking two statuses')
    assert.equal(await connectionBanner.count(), 0, 'the update immediately clears the connection banner')
    await page.evaluate(() => {
      window.__DSH_UI_STATE__.setRemoteApplyNotice('正在备份更新前的数据…')
      window.dispatchEvent(new Event('online'))
      document.dispatchEvent(new Event('visibilitychange'))
      window.__DSH_CONNECTION_NOTE__.evaluate('unreachable')
    })
    assert.equal(probes, probesBeforeUpdate, 'planned update downtime does not issue connection probes')
    assert.equal(await connectionBanner.count(), 0)
    assert.ok(await page.locator('[data-dsh-ui-status] .dshBoot__spinner').isVisible())
    assert.equal(await page.locator('[data-dsh-ui-status]').evaluate(node => getComputedStyle(node).backgroundColor), palette.contentBackground)
    const savingRotation = () => page.locator('[data-dsh-ui-status] .dshBoot__spinner').evaluate(node => getComputedStyle(node).transform)
    const savingBefore = await savingRotation()
    await page.waitForTimeout(150)
    assert.notEqual(await savingRotation(), savingBefore, 'the saving ring moves even with reduced motion enabled')
    await page.screenshot({ path: join(root, `saving-${dark ? 'dark' : 'light'}.png`) })
    await page.evaluate(() => window.__DSH_UI_STATE__.finishRemoteApply())
    assert.equal(await page.locator('[data-dsh-ui-status]').count(), 0)
    await connectionBanner.waitFor({ state: 'visible' })
    assert.equal(probes, probesBeforeUpdate + 1, 'ending the update resumes genuine failure detection')
    probeStatus = 404
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await connectionBanner.waitFor({ state: 'detached' })
    // The current update flow does not capture UI state. Its native progress
    // events must cover the old, disconnected document before navigation.
    await page.evaluate(() => {
      window.nativeProgress = step => window.dispatchEvent(new CustomEvent('dsh-update-progress', { detail: { step } }))
      const draft = document.createElement('textarea'); draft.id = 'reconnection-draft'; draft.value = 'saved draft'
      draft.style.cssText = 'position:fixed;top:60px;left:20px;'
      document.body.append(draft); draft.focus()
      window.nativeProgress('verifying')
    })
    assert.equal(await loading.count(), 0, 'candidate checks leave the current page usable')
    await page.evaluate(() => window.nativeProgress('saving-sessions'))
    assert.ok(await loading.isVisible(), 'native shutdown paints feedback without a UI snapshot')
    assert.equal(await loading.locator('.dshBoot__loadingLabel').innerText(), '重新连接中')
    assert.equal(await loading.locator('.dshBoot__skeleton').getAttribute('aria-hidden'), 'true')
    assert.equal(await page.evaluate(() => window.__DSH_UI_STATE__.isConnectionSuspended()), true)
    await page.keyboard.type('unexpected input')
    assert.equal(await page.locator('#reconnection-draft').inputValue(), 'saved draft', 'reconnection blocks edits on the retired backend')
    assert.equal(await page.evaluate(() => {
      const control = document.createElement('button'); control.className = 'dshTb__control'
      document.body.append(control)
      const allowed = control.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      control.remove(); return allowed
    }), true, 'native window controls remain available')
    const nativeProbes = probes
    await page.evaluate(() => {
      window.nativeSkeleton = document.querySelector('.dshBoot__skeleton')
      window.nativeSpinner = document.querySelector('.dshBoot__spinner')
      window.nativeProgress('checkpointing')
      window.nativeProgress('starting')
      document.dispatchEvent(new Event('dsh-desktop:titlebar-ready'))
      window.dispatchEvent(new Event('online'))
      window.__DSH_CONNECTION_NOTE__.evaluate('unreachable')
    })
    assert.ok(await loading.isVisible(), 'title-bar handoff cannot end native reconnection')
    assert.equal(await loading.locator('.dshBoot__loadingHint').innerText(), '正在启动新版…')
    assert.equal(await page.evaluate(() => window.nativeSkeleton === document.querySelector('.dshBoot__skeleton')
      && window.nativeSpinner === document.querySelector('.dshBoot__spinner')), true, 'progress updates preserve animation nodes')
    assert.equal(probes, nativeProbes, 'native update downtime suspends failure probes')
    assert.equal(await connectionBanner.count(), 0)
    const motion = () => loading.locator('.dshBoot__skeleton').evaluate(node => getComputedStyle(node).animationName)
    assert.equal(await motion(), 'none', 'system reduced motion keeps placeholders still')
    await page.evaluate(() => document.documentElement.setAttribute('data-dsh-desktop-animation', 'on'))
    assert.equal(await motion(), 'dsh-boot-breathe')
    const opacity = () => loading.locator('.dshBoot__skeleton').evaluate(node => getComputedStyle(node).opacity)
    const opacityBefore = await opacity()
    await page.waitForTimeout(150)
    assert.notEqual(await opacity(), opacityBefore, 'enabled skeletons breathe')
    await page.screenshot({ path: join(root, `reconnecting-${dark ? 'dark' : 'light'}.png`) })
    await page.evaluate(() => document.documentElement.setAttribute('data-dsh-desktop-animation', 'off'))
    assert.equal(await motion(), 'none', 'explicit animation off stops decorative motion')
    await page.setViewportSize({ width: 375, height: 600 })
    assert.equal(await loading.locator('.dshBoot__skeletonSidebar').isVisible(), false, 'narrow windows reserve space for the status')
    const card = await loading.locator('.dshBoot__loadingContent').boundingBox()
    assert.ok(card.x >= 0 && card.x + card.width <= 375 && card.y >= 44 && card.y + card.height <= 600)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.screenshot({ path: join(root, `reconnecting-narrow-${dark ? 'dark' : 'light'}.png`) })
    await page.evaluate(() => { window.nativeProgress('rolling-back'); window.nativeProgress('rolled-back') })
    assert.ok(await loading.isVisible(), 'rollback retains placeholders until the restored backend reconnects')
    for (const end of ['failed', 'cancelled', 'complete']) {
      await page.evaluate(step => { window.nativeProgress('starting'); window.nativeProgress(step) }, end)
      assert.equal(await loading.count(), 0, end + ' releases the old page')
      assert.equal(await page.evaluate(() => window.__DSH_UI_STATE__.isConnectionSuspended()), false)
    }
    await page.keyboard.type(' resumed')
    assert.equal(await page.locator('#reconnection-draft').inputValue(), 'saved draft resumed', 'input resumes when reconnection ends')
    await page.setViewportSize({ width: 1280, height: 840 })
    // Generic settings restarts and restoration share the same placeholders.
    await page.evaluate(async () => {
      await window.__DSH_UI_STATE__.prepareRemoteApply('0.2.0', '正在保存界面并重启 DSH…')
      window.restoreSkeleton = document.querySelector('.dshBoot__skeleton')
      window.restoreSpinner = document.querySelector('.dshBoot__spinner')
      window.__DSH_UI_STATE__.setRemoteApplyNotice('正在恢复界面…')
    })
    assert.equal(await page.evaluate(() => window.restoreSkeleton === document.querySelector('.dshBoot__skeleton')
      && window.restoreSpinner === document.querySelector('.dshBoot__spinner')), true, 'restore stage notices keep animations continuous')
    await page.evaluate(() => window.__DSH_UI_STATE__.configure({ identity: { windowGeneration: 1, operationId: 1 }, phase: 'restore-failed', error: 'snapshot-restore-timeout' }))
    assert.equal(await page.locator('[data-dsh-ui-status]').getAttribute('role'), 'alert')
    assert.ok(await page.locator('[data-dsh-ui-retry]').isVisible(), 'failure retains an actionable retry')
    assert.equal(await page.locator('.dshBoot__skeleton').count(), 0, 'failure stops skeleton animation')
    await page.evaluate(() => window.__DSH_UI_STATE__.configure({ identity: { windowGeneration: 1, operationId: 1 }, phase: 'active' }))
    assert.deepEqual(errors, [], 'no runtime errors through reconnection and restoration')
    // The local installation page uses the same captured content and text colors.
    const local = await browser.newPage({ viewport: { width: 1280, height: 840 } })
    const localCss = await readFile('src-tauri/ui/style.css', 'utf8')
    await local.route('http://localhost/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><style>' + localCss + '</style></head><body></body></html>' }))
    await local.goto('http://localhost')
    await local.evaluate(palette => {
      window.__DSH_DESKTOP_BOOT_HOST__ = true
      window.__TAURI__ = { core: { invoke: async command => command === 'desktop_boot_context' ? { local: true, updating: true, restoring: true, palette } : false } }
    }, palette)
    await local.addScriptTag({ content: boot })
    await local.waitForFunction(() => document.documentElement.hasAttribute('data-dsh-boot-scheme'))
    assert.equal(await local.locator('body').evaluate(node => getComputedStyle(node).backgroundColor), palette.contentBackground)
    assert.equal(await local.locator('body').evaluate(node => getComputedStyle(node).color), palette.foreground)
    await local.screenshot({ path: join(root, `local-${dark ? 'dark' : 'light'}.png`) })
    await local.close()
    await page.close()
  }
  console.log('PASS: light/dark native reconnection and restoration use stable skeletons, respect motion settings, fit narrow windows, and release on completion or failure')
  console.log('Screenshots: ' + root)
} finally { await browser.close() }
