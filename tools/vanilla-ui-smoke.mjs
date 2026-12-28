import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'
import { offlineModelPatch, handleOnboarding } from './dsh-ui-helpers.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_PATH || join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))
const bin = process.env.DSH_DESKTOP_DSH_BIN || join(process.env.APPDATA, 'npm/node_modules/@deepseek-ai/dsh/lib/bin.js')
const version = JSON.parse(await readFile(join(dirname(dirname(bin)), 'package.json'))).version
const root = await mkdtemp(resolve('target/settings-desktop-'))
const probe = join(root, 'probe')
await mkdir(probe)
await writeFile(join(probe, 'package.json'), JSON.stringify({ name: 'vanilla-ui-probe', type: 'module', main: 'index.js',
  exports: { '.': './index.js', './client': './client.js' }, dsh: { client: { platform: 'web' } } }))
await writeFile(join(probe, 'index.js'), 'export function apply() {}')
await writeFile(join(probe, 'client.js'), "window.__ModuleLoader__.load({id:'vanilla-ui-probe',factory:()=>({inject:['slots','sidebarRightTabs','modules'],apply(ctx){window.uiProbe=ctx}})})")
const overlay = (await readFile('dsh-plugin/desktop-notify.patch.yml','utf8')).replace(/name: \.\/([^\s]+)/g, (_,file) => 'name: ' + pathToFileURL(resolve('dsh-plugin',file)).href)
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const errors = []
console.log(version, root)
async function compare(enhanced, expected) {
  const home = join(root, enhanced ? 'desktop' : 'original'), patch = join(home,'overlay.yml')
  await mkdir(home)
  await writeFile(patch, (enhanced ? overlay : '') + offlineModelPatch + '\n- insert:\n    - id: vanilla-ui-probe\n      name: ' + pathToFileURL(join(probe, 'index.js')).href + '\n')
  const child = spawn(process.execPath,[bin, 'web', '--patch', patch, '--no-open', '--port','0'], { cwd:home, windowsHide:true,
    stdio:['ignore','pipe','pipe'],env:{...process.env,DSH_HOME:home,DSH_DESKTOP_DSH_BIN:bin,DSH_TELEMETRY_DISABLED:'1',DSH_UI_SMOKE_KEY:'offline',
      DSH_DESKTOP_CHANGES_DIR:join(home,'changes') } })
  const exited = once(child,'exit')
  let output = '', page
  child.stdout.on('data', data => {output += data})
  child.stderr.on('data', data => {output += data})
  try {
    for (let i = 0; i < 500 && !output.includes('dsh web: http') && child.exitCode === null; i++) await delay(100)
    const url = output.match(/dsh web: (http:\/\/[^\s\u001b]+)/)?.[1]
    if (!url) throw Error(output.slice(-1800))
    page = await browser.newPage({viewport:{width:1280,height:850},locale:'zh-CN'})
    page.on('pageerror', e => errors.push(e.message))
    if (enhanced) await page.addInitScript(() => {
      window.modes = []
      document.addEventListener('dsh-desktop:ui-mode',e=>window.modes.push(e.detail.mode))
      window.__DSH_DESKTOP_BOOT_HOST__ = true
      window.__TAURI__ = {core:{ Channel: class {}, invoke: async name => name === 'check_dsh_update' ? {current:'test',latest:'test'} : false }}
    })
    await handleOnboarding(page)
    await page.goto(url)
    const read = async () => {
      await page.waitForFunction(() => window.uiProbe && window.uiProbe.slots.entries('settings.section').length >= 3)
      await delay(1250)
      return page.evaluate(() => {
        const {slots,sidebarRightTabs} = window.uiProbe
        const result = {}
        for (const slot of ['settings.section','settings.section.icon','settings.general.item','settings.plugins.tab','plugins.tab',
          'sidebar.right.tab.document','conversation.session.header.utilities','conversation.session.header.actions','conversation.chat.node','settings.launcher','conversation.input.overlay','sidebar.right.pane.tab']) {
          result[slot] = slots.entries(slot).map(entry => entry.options.id ?? entry.options.key ?? entry.locale ?? '').sort()
        }
        result.browser = !!sidebarRightTabs.get('browser')
        result.changes = !!sidebarRightTabs.get('desktop-changes')
        return result
      })
    }
    const initial = await read()
    if (!enhanced) return initial
    const change = async mode => {
      await page.evaluate(mode => document.dispatchEvent(new CustomEvent('dsh-desktop:set-ui-mode',{detail:{mode}})),mode)
      await page.waitForFunction(mode => document.documentElement.dataset.dshUi === mode,mode,{timeout:4000})
    }
    const original = async () => {
      const state = await read()
      const details = await page.evaluate(() => ({
        current: document.documentElement.dataset.dshUi,
        changesStyle: [...document.querySelectorAll('style')].filter(s=>s.textContent.includes('.dshChangesSettings')).length,
        modes: window.modes,
        styles: window.__DSH_UI_STYLES__?.map(([style,kind])=>[kind,style?.disabled]),
        extra: Array.from(document.querySelectorAll('[data-dsh-desktop], [data-dsh-relocated], [data-dsh-danger], [data-dsh-session-tabs], [data-dsh-archive-panel], [data-slot-error], [data-dsh-terminal-dock]')).map(n=>n.tagName+' '+n.className),
        header: !!document.querySelector('.dshTb'),
        failures: window.uiProbe.modules.entries.state.getSnapshot().failures,
      }))
      assert.deepEqual(state,expected)
      assert.deepEqual(details.extra,[])
      assert.deepEqual(details.failures,[])
      assert.equal(details.header, true)
      assert.ok(details.styles.length >= 5 && details.styles.every(([kind,disabled])=>disabled === (kind!=='chrome')))
    }
    assert.ok(initial['settings.section'].includes('remote-control'))
    await change('vanilla')
    await original()
    await page.reload()
    await original()
    await change('desktop')
    assert.deepEqual(await read(),initial)
    await change('vanilla')
    await original()
    assert.deepEqual(errors,[])
    console.log('PASS',version)
  } catch (error) {
    if (page) {
      console.log((await page.locator('body').innerText()).slice(0,320))
      await page.screenshot({path:join(home,'failure.png')})
    }
    throw error
  } finally {
    await page?.close()
    if (child.exitCode === null) child.kill()
    await exited
  }
}
try { await compare(true,await compare(false)) }
finally { await browser.close() }
