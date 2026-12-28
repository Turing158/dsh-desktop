import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { observeUpdateActivity } from './title-bar/activity.mjs'

const source = readFileSync(new URL('./title-bar/client.js', import.meta.url), 'utf8')
const flush = () => new Promise(setImmediate)
const tags = { latest: '0.2.0-rc.2', preview: '0.2.1-alpha.2' }
const desktopRelease = { current: '0.1.0', release: { version: '0.2.0', name: 'Desktop v0.2.0', notes: '## Changes\n- Fixes',
  publishedAt: '2026-10-05T14:59:05Z', prerelease: false, updateAvailable: true,
  url: 'https://github.com/Turing158/dsh-desktop/releases/tag/v0.2.0' } }
const downloadable = { ...desktopRelease, release: { ...desktopRelease.release,
  download: { sources: ['GitHub', 'gh-proxy.com', 'ghproxy.net'], size: 1048576 } } }

function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

test('snapshot provider permits version queries but keeps installation and external launch exclusive', () => {
  const start=source.indexOf("return bridge.registerProvider('title-bar', {")
  const providerSource=source.slice(start,source.indexOf('\n      }, [rename,',start))
  const state={renamePending:false,updatePending:{current:true},desktopUpdatePending:{current:true},
    dshUpdate:{busy:'check'},desktopUpdate:{busy:'check'},setOpenMenu(){},rename:null,confirm:null,aboutOpen:false,updateOpen:false}
  const provider=vm.runInNewContext('(function(){'+providerSource+'})()', {...state,bridge:{registerProvider:(_id,provider)=>provider}})
  assert.equal(provider.capture(),null)
  for(const busy of ['waiting','install',null]) {
    state.dshUpdate.busy=busy
    assert.throws(()=>provider.capture(),/snapshot-input-busy/)
  }
  state.dshUpdate.busy='check';state.desktopUpdate.busy='open'
  assert.throws(()=>provider.capture(),/snapshot-input-busy/)
})

// Render the actual title-bar bundle with stateful hooks; only the external UI
// primitives and native IPC are stubs. Tests click its real handlers and await
// controlled native responses, including repeated clicks before a rerender.
function fixture({ check = async () => ({ current: tags.latest, ...tags }), install,
  checkDesktop = async () => desktopRelease, openRelease, downloadDesktop, cancelDesktop, installDesktop,
  host = true, capture = async () => ({ page: { kind: 'dsh' } }),
  prepare, cancelCandidate, progress = async () => null, bridge = true,
  timers = { setTimeout, clearTimeout },
  nativeActivity = async () => false,
  sessions = { refresh: async () => {}, list: { getSnapshot: () => ({ phase: 'ready', ids: [], byId: {} }) } } } = {}) {
  let factory, slot, cursor = 0
  const hooks = [], calls = [], focused = []
  const React = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const at = cursor++
      if (!(at in hooks)) hooks[at] = typeof initial === 'function' ? initial() : initial
      return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value }]
    },
    useRef(initial) {
      const at = cursor++
      if (!(at in hooks)) hooks[at] = { current: initial }
      return hooks[at]
    },
    useReducer(_reducer, initial) { return this.useState(initial) },
    useEffect() {},
  }
  const sandbox = {
    AbortController, crypto:{randomUUID:()=> '11111111-1111-4111-8111-111111111111'}, ...timers,
    __DSH_REMOTE_IDENTITY__: { backendInstance: 1, documentNonce: [1] },
    __DSH_DESKTOP_BOOT__: { capturePalette: () => ({ dark: false, background: 'rgb(246, 248, 250)', foreground: 'rgb(20, 22, 24)', border: 'rgb(200, 202, 204)' }) },
    __DSH_UI_STATE__: bridge ? {
      prepareRemoteApply: async version => { calls.push({ command: 'capture', version }); return capture() },
      finishRemoteApply: () => calls.push({ command: 'unfreeze' }),
    } : undefined,
    document: {
      body: {}, addEventListener() {},
      getElementById: id => ({ focus: () => focused.push(id) }),
      documentElement: { getAttribute: () => null, style: { setProperty() {} } },
    },
    getSelection: () => null,
    __ModuleLoader__: { load: entry => { factory = entry.factory } },
    __TAURI__: host ? { core: { Channel: class {}, invoke: async (command, args) => {
      calls.push({ command, args })
      if (command === 'check_dsh_update') return check?.()
      if (command === 'install_dsh_update') return install?.(args.channel, args.targetVersion)
      if (command === 'prepare_dsh_candidate') return prepare?.(args)
      if (command === 'cancel_dsh_candidate') return cancelCandidate?.(args)
      if (command === 'dsh_update_activity') return nativeActivity()
      if (command === 'dsh_update_progress') return progress()
      if (command === 'remote_status') return { frontendVersion: '0.1.5-rc.2' }
      if (command === 'check_desktop_update') return checkDesktop()
      if (command === 'download_desktop_update') return downloadDesktop(args)
      if (command === 'cancel_desktop_update') return cancelDesktop(args)
      if (command === 'install_desktop_update') return installDesktop(args)
      if (command === 'open_desktop_release') return openRelease?.(args.url)
      return ''
    } } } : undefined,
  }
  sandbox.window = sandbox
  vm.runInNewContext(source, sandbox)
  factory(name => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: tree => tree }
    if (name === '@deepseek-ai/dsh-client-ui-primitives') return { Menu: 'Menu', Modal: 'Modal', Button: 'Button', Input: 'Input' }
    throw Error(name)
  }).apply({ sessions, effect: fn => fn(), slots: {
    inject(_name, fn) { fn() },
    register(_options, component) { slot = component },
  } })

  function render() {
    cursor = 0
    const nodes = []
    function visit(node) {
      if (Array.isArray(node)) { node.forEach(visit); return }
      if (!node || typeof node !== 'object') return
      if (typeof node.type === 'function') { visit(node.type(node.props)); return }
      nodes.push(node)
      visit(node.props?.children)
      visit(node.props?.anchor)
      visit(node.props?.footer)
    }
    visit(slot())
    return nodes
  }
  const menu = () => render().find(node => node.type === 'Menu' && node.props.anchor.props.children.includes('更多'))
  const item = () => menu().props.items.find(item => item.id === 'dsh-update')
  const button = label => render().find(node => node.type === 'Button' && node.props.children.includes(label))
  function openMore() { menu().props.anchor.props.onClick() }
  function selectUpdate() { menu().props.onSelect('dsh-update') }
  function openDialog() { if (!menu().props.open) openMore(); selectUpdate() }
  function closeDialog() { render().find(node => node.type === 'Modal').props.onClose() }
  const tab = id => render().find(node => node.props.id === 'dsh-update-tab-' + id)
  function selectTab(id) { tab(id).props.onClick() }
  const status = () => render().find(node => node.props.role === 'status')?.props.children[0]
  const updateCalls = () => calls.filter(call => /dsh_update$/.test(call.command))
  const desktopCalls = () => calls.filter(call => call.command === 'check_desktop_update')
  return { render, menu, item, button, openMore, selectUpdate, openDialog, closeDialog, updateCalls, desktopCalls, calls, tab, selectTab, status, focused }
}

test('rolled back update displays its original failure alongside the restored version', async () => {
  const f = fixture({
    check: async () => ({ current: tags.latest, ...tags, stagedUpdate: true }),
    progress: async () => ({ step: 'rolled-back', error: 'update-checkpoint-source-changed' }),
  })
  f.openDialog(); await flush(); f.selectTab('dsh')
  const nodes = f.render()
  assert.ok(nodes.some(node => node.props?.role === 'alert' && node.props.children.includes('update-checkpoint-source-changed')))
  assert.ok(nodes.some(node => node.props?.role === 'status' && node.props.children.includes('更新未完成，已恢复旧版和数据。')))
})

for (const [code, message] of [
  ['CERT_NOT_YET_VALID', '更新源的证书尚未生效。请检查 Windows 日期、时间和时区，同步时间后重新检测。'],
  ['CERT_HAS_EXPIRED', '更新源的证书已过期。请检查系统时间；时间正确时，请稍后重试或检查更新源。'],
  ['SELF_SIGNED_CERT_IN_CHAIN', '无法验证更新源的证书。请检查网络代理和证书配置后重试。'],
  ['ECONNRESET', '操作未完成，请展开错误详情。'],
]) {
  test(`update failure ${code} displays guidance and keeps the complete log in closed details`, async () => {
    const detail = `npm view @deepseek-ai/dsh dist-tags 失败：npm error code ${code}\nnpm error request failed\nC:\\Temp\\npm-debug.log`
    const f = fixture({ check: async () => { throw detail } })
    f.openDialog(); await flush(); f.selectTab('dsh')
    const nodes = f.render()
    assert.ok(nodes.some(node => node.props.role === 'alert' && node.props.children.includes(message)))
    assert.equal(nodes.find(node => node.type === 'details').props.open, undefined)
    assert.ok(nodes.some(node => node.type === 'pre' && node.props.children.includes(detail)))
    assert.equal(f.button('最新稳定版').props.disabled, true)
    assert.equal(f.button('重新检测').props.disabled, false)
  })
}

test('one click opens the dialog and starts both checks without duplicate requests', async () => {
  const pending = deferred(), desktop = deferred()
  const f = fixture({ check: () => pending.promise, checkDesktop: () => desktop.promise })
  assert.equal(f.item().label, '检测更新...')
  f.openMore()
  const select = f.menu().props.onSelect
  select('dsh-update'); select('dsh-update')
  assert.equal(f.updateCalls().length, 1)
  assert.equal(f.desktopCalls().length, 1)
  assert.equal(f.menu().props.open, false)
  assert.ok(f.render().some(node => node.type === 'Modal' && node.props.title === '检测更新'))
  assert.equal(f.tab('desktop').props['aria-selected'], true)
  assert.equal(f.status(), '正在检测软件更新…')
  assert.equal(f.button('重新检测').props.disabled, true)
  f.selectTab('dsh')
  assert.equal(f.status(), '正在检测 dsh 更新…')
  desktop.resolve(desktopRelease); await flush()
  assert.equal(f.status(), '正在检测 dsh 更新…', 'desktop completion does not clear the dsh spinner')
  f.selectTab('desktop')
  assert.equal(f.status(), '发现新版本')
  pending.resolve({ current: '0.1.5-rc.2', ...tags })
  await flush()
  f.selectTab('dsh')
  assert.equal(f.status(), 'dsh 可更新')
  assert.equal(f.item().label, '检测更新...')
  assert.equal(f.updateCalls().length, 1, 'switching tabs does not run another check')
})

for (const [current, latest, preview, label, stableDisabled, previewDisabled] of [
  [tags.latest, tags.latest, tags.preview, 'dsh 已是最新版', true, false],
  [tags.preview, tags.latest, tags.preview, 'dsh 已是最新预览版', false, true],
  ['0.1.5-rc.2', tags.latest, tags.preview, 'dsh 可更新', false, false],
  ['1.0.0', '1.0.0', '1.0.0', 'dsh 已是最新版', true, undefined],
  ['0.9.0', '1.0.0', '1.0.0', 'dsh 可更新', false, undefined],
  ['1.1.0-beta.1', '1.0.0', '1.1.0-beta.1', 'dsh 已是最新预览版', false, true],
  ['1.1.0', '1.0.0', '1.1.0', 'dsh 已是最新预览版', false, true],
  ['0.2.1-alpha.1', tags.latest, tags.preview, 'dsh 可更新', false, false],
]) {
  test(`version comparison: ${current} / ${latest} / ${preview}`, async () => {
    const f = fixture({ check: async () => ({ current, latest, preview }), install: async () => latest })
    f.openMore(); f.selectUpdate(); await flush()
    f.selectTab('dsh')
    assert.equal(f.status(), label)
    assert.equal(f.tab('dsh').props.children.some(node => node?.props?.className === 'dshTb__updateDot'), label === 'dsh 可更新')
    assert.equal(f.button('最新稳定版').props.disabled, stableDisabled)
    assert.equal(f.button('最新预览版')?.props.disabled, previewDisabled)
    assert.equal(f.render().some(node => node.type === 'dt' && node.props.children.includes('最新预览版')), latest !== preview)
    if (latest !== preview) assert.ok(f.render().some(node => node.type === 'code' && node.props.children.includes(preview)))
    if (stableDisabled) f.button('最新稳定版').props.onClick()
    if (previewDisabled) f.button('最新预览版').props.onClick()
    assert.equal(f.updateCalls().length, 1, 'a disabled channel cannot start installation')
    if (latest === preview && !stableDisabled) {
      f.button('最新稳定版').props.onClick(); await flush()
      assert.equal(f.updateCalls().length, 2)
      assert.equal(f.updateCalls()[1].args.channel, 'latest')
      assert.equal(f.status(), '正在更新 dsh…')
      assert.equal(f.button('最新稳定版').props.disabled, true)
      assert.equal(f.button('最新预览版'), undefined)
    }
  })
}

for (const channel of ['latest', 'preview']) {
  test(`${channel} update sends no page state and waits for native navigation`, async () => {
    const pending = deferred()
    const f = fixture({ check: async () => ({ current: '0.1.5-rc.2', ...tags }), install: () => pending.promise })
    f.openDialog(); await flush(); f.selectTab('dsh')
    const selected = f.button(channel === 'latest' ? '最新稳定版' : '最新预览版')
    const other = f.button(channel === 'latest' ? '最新预览版' : '最新稳定版')
    selected.props.onClick(); selected.props.onClick(); other.props.onClick()
    await flush()
    assert.equal(f.button('最新稳定版').props.disabled, true)
    assert.equal(f.button('最新预览版').props.disabled, true)
    assert.equal(f.button('重新检测').props.disabled, true)
    const calls = f.updateCalls()
    assert.equal(calls.length, 2)
    assert.equal(calls[1].command, 'install_dsh_update')
    assert.equal(calls[1].args.channel, channel)
    assert.equal(calls[1].args.targetVersion, tags[channel])
    assert.equal('payload' in calls[1].args, false)
    assert.equal(calls[1].args.identity.backendInstance, 1)
    assert.equal(calls[1].args.palette.background, 'rgb(246, 248, 250)')
    assert.equal(f.calls.some(call => call.command === 'capture'), false)
    // Dismiss and reopen while installing: status is retained and no new call.
    f.render().find(node => node.type === 'Modal').props.onClose()
    f.openDialog()
    f.selectTab('dsh')
    assert.equal(f.button('最新稳定版').props.disabled, true)
    pending.resolve(); await flush()
    assert.equal(f.button('最新稳定版').props.disabled, true)
    assert.equal(f.button('最新预览版').props.disabled, true)
    assert.equal(f.calls.some(call => call.command === 'unfreeze'), false)
    assert.ok(f.render().some(node => node.type === 'code' && node.props.children.includes('0.1.5-rc.2')), 'acceptance does not claim installation succeeded')
  })
}

test('preview installation pins the checked version while the registry changes', async () => {
  let current = tags.latest, published = tags.preview
  const f = fixture({ check: async () => ({ current, latest: tags.latest, preview: published }),
    install: async (_channel, targetVersion) => { current = targetVersion; return current } })
  f.openDialog(); await flush(); f.selectTab('dsh')
  published = '0.2.1-alpha.3'
  f.button('最新预览版').props.onClick(); await flush()
  assert.equal(f.updateCalls()[1].args.channel, 'preview')
  assert.equal(f.updateCalls()[1].args.targetVersion, tags.preview)
  assert.equal(f.status(), '正在更新 dsh…')
  assert.equal(f.button('最新预览版').props.disabled, true)
})

for (const channel of ['latest','preview']) {
  test(`${channel} candidate preparation pins the checked version and leaves the UI usable`, async () => {
    const pending=deferred(),versions={current:'0.1.5-rc.2',...tags,candidateOnly:true}
    const f=fixture({check:async()=>versions,prepare:()=>pending.promise})
    f.openDialog();await flush();f.selectTab('dsh')
    f.button(channel==='latest'?'最新稳定版':'最新预览版').props.onClick();await flush()
    assert.equal(f.status(),'正在准备候选版本…');assert.ok(f.button('取消准备'))
    const request=f.calls.find(call=>call.command==='prepare_dsh_candidate')
    assert.equal(request.args.targetVersion,tags[channel]);assert.equal(request.args.identity.backendInstance,1)
    assert.equal(f.calls.some(call=>['capture','install_dsh_update','dsh_update_activity'].includes(call.command)),false)
    pending.resolve({id:'candidate',version:tags[channel],switchAvailable:false});await flush()
    assert.equal(f.button('最新稳定版').props.disabled,false)
    assert.ok(f.render().some(node=>node.props.role==='status' && String(node.props.children).includes('已准备并校验')))
    assert.ok(f.render().some(node=>node.type==='code' && node.props.children.includes('0.1.5-rc.2')))
  })
}

test('candidate cancellation uses the same request and waits for preparation to release its owner', async () => {
  const pending=deferred(),f=fixture({check:async()=>({current:'0.1.5-rc.2',...tags,candidateOnly:true}),prepare:()=>pending.promise})
  f.openDialog();await flush();f.selectTab('dsh');f.button('最新稳定版').props.onClick();await flush()
  f.button('取消准备').props.onClick();await flush()
  assert.equal(f.button('最新稳定版').props.disabled,true)
  assert.equal(f.calls.find(call=>call.command==='cancel_dsh_candidate').args.requestId,
    f.calls.find(call=>call.command==='prepare_dsh_candidate').args.requestId)
  pending.reject(Error('runtime-candidate-cancelled'));await flush()
  assert.equal(f.button('最新稳定版').props.disabled,false)
  assert.ok(f.render().some(node=>node.props.role==='status' && String(node.props.children).includes('已取消')))
})

test('candidate installation failure keeps the current version and can be retried without capture', async () => {
  const f=fixture({check:async()=>({current:'0.1.5-rc.2',...tags,candidateOnly:true}),prepare:async()=>{throw Error('runtime-candidate-install-failed')}})
  f.openDialog();await flush();f.selectTab('dsh');f.button('最新稳定版').props.onClick();await flush()
  assert.equal(f.button('最新稳定版').props.disabled,false)
  assert.ok(f.render().some(node=>node.props.role==='alert' && String(node.props.children).includes('当前版本继续运行')))
  assert.equal(f.calls.some(call=>call.command==='capture'),false)
})

for (const code of ['update-data-layout-unsupported', 'update-session-schema-unsupported']) {
  test(`${code} retains data compatibility checks without capturing the page`, async () => {
    const f = fixture({check:async()=>({current:'0.1.5-rc.2',...tags,stagedUpdate:true}),
      prepare:async()=>({id:'ready',version:tags.preview,switchAvailable:true}),install:async()=>{throw Error(code)}})
    f.openDialog();await flush();f.selectTab('dsh');f.button('最新预览版').props.onClick();await flush();await flush()
    assert.equal(f.button('最新预览版').props.disabled,false)
    assert.ok(f.render().some(node=>node.props.role==='alert'&&String(node.props.children).includes('当前数据布局或会话格式')))
    assert.equal(f.calls.some(call=>call.command==='capture'||call.command==='unfreeze'),false)
    assert.equal(f.calls.some(call=>call.command==='cancel_dsh_candidate'),true)
  })
}

for (const channel of ['latest','preview']) {
  test(`${channel} staged update hands the exact candidate to native switching without UI capture`, async () => {
    const pending=deferred(),f=fixture({check:async()=>({current:'0.1.5-rc.2',...tags,stagedUpdate:true,candidateOnly:false}),prepare:()=>pending.promise})
    f.openDialog();await flush();f.selectTab('dsh');f.button(channel==='latest'?'最新稳定版':'最新预览版').props.onClick();await flush()
    assert.equal(f.calls.some(c=>c.command==='capture'),false)
    assert.equal(f.status(),'正在准备候选版本…')
    pending.resolve({id:'verified-candidate',version:tags[channel],switchAvailable:true});await flush();await flush()
    const install=f.calls.find(c=>c.command==='install_dsh_update')
    assert.equal(install.args.candidateId,'verified-candidate');assert.equal(install.args.targetVersion,tags[channel])
    assert.ok(f.calls.findIndex(c=>c.command==='prepare_dsh_candidate')<f.calls.findIndex(c=>c.command==='install_dsh_update'))
    assert.equal(f.calls.some(c=>c.command==='capture'),false)
    assert.equal('payload' in install.args,false)
    assert.equal(f.calls.some(c=>c.command==='unfreeze'),false)
    assert.equal(f.calls.some(c=>c.command==='cancel_dsh_candidate'),false)
  })
}
test('closing a completed candidate-only dialog releases the prepared candidate',async()=>{
  const f=fixture({check:async()=>({current:'0.1.5-rc.2',...tags,candidateOnly:true}),
    prepare:async()=>({id:'ready',version:tags.preview,switchAvailable:false})})
  f.openDialog();await flush();f.selectTab('dsh');f.button('最新预览版').props.onClick();await flush()
  const request=f.calls.find(c=>c.command==='prepare_dsh_candidate')
  f.closeDialog();await flush()
  const cancelled=f.calls.find(c=>c.command==='cancel_dsh_candidate')
  assert.equal(cancelled.args.requestId,request.args.requestId)
  assert.equal(f.calls.some(c=>c.command==='install_dsh_update'),false)
})

test('cancelling a staged wait releases the already prepared candidate',async()=>{
  const f=fixture({check:async()=>({current:'0.1.5-rc.2',...tags,stagedUpdate:true}),nativeActivity:async()=>true,
    prepare:async()=>({id:'ready',version:tags.preview,switchAvailable:true})})
  f.openDialog();await flush();f.selectTab('dsh');f.button('最新预览版').props.onClick();await flush();await flush()
  const request=f.calls.find(c=>c.command==='prepare_dsh_candidate')
  f.button('取消等待').props.onClick();await flush()
  assert.equal(f.calls.find(c=>c.command==='cancel_dsh_candidate').args.requestId,request.args.requestId)
  assert.equal(f.calls.some(c=>c.command==='install_dsh_update'),false)
})

test('cancelled staged preparation cannot activate a late successful candidate',async()=>{
  const pending=deferred(),f=fixture({check:async()=>({current:'0.1.5-rc.2',...tags,stagedUpdate:true}),prepare:()=>pending.promise})
  f.openDialog();await flush();f.selectTab('dsh');f.button('最新预览版').props.onClick();await flush()
  f.button('取消准备').props.onClick();pending.resolve({id:'late',version:tags.preview,switchAvailable:true});await flush()
  assert.equal(f.calls.some(c=>c.command==='install_dsh_update'||c.command==='capture'),false)
  assert.equal(f.button('最新预览版').props.disabled,false)
})

test('preview display and installation ignore next and alpha tags', async () => {
  const f = fixture({ check: async () => ({ current: tags.latest, ...tags, next: tags.latest, alpha: '0.2.1-alpha.1' }),
    install: async (_channel, targetVersion) => targetVersion })
  f.openDialog(); await flush(); f.selectTab('dsh')
  assert.ok(f.render().some(node => node.type === 'code' && node.props.children.includes(tags.preview)))
  f.button('最新预览版').props.onClick(); await flush()
  assert.equal(f.updateCalls()[1].args.targetVersion, tags.preview)
  assert.equal(f.status(), '正在更新 dsh…')
})

test('a failed check stays clickable, shows its error, and can be retried', async () => {
  let attempts = 0
  const f = fixture({ check: async () => {
    if (++attempts === 1) throw Error('registry unavailable')
    return { current: tags.latest, ...tags }
  } })
  f.openMore(); f.selectUpdate(); await flush()
  assert.equal(Boolean(f.item().disabled), false)
  f.selectTab('dsh')
  assert.equal(f.status(), 'dsh 检测失败')
  assert.equal(f.button('最新稳定版').props.disabled, true)
  assert.equal(f.button('最新预览版').props.disabled, true)
  assert.ok(f.render().some(node => node.props.role === 'alert' && node.props.children.includes('registry unavailable')))
  f.button('重新检测').props.onClick(); await flush()
  assert.equal(f.status(), 'dsh 已是最新版')
  assert.equal(f.button('最新预览版').props.disabled, false)
})

test('rejected update releases the page and preserves the last verified version', async () => {
  let attempts = 0
  const f = fixture({ check: async () => ({ current: '0.1.5-rc.2', ...tags }), install: async () => {
    if (++attempts === 1) throw Error('npm EACCES')
    return tags.latest
  } })
  f.openDialog(); await flush(); f.selectTab('dsh')
  f.button('最新稳定版').props.onClick(); await flush()
  assert.equal(f.status(), 'dsh 更新失败')
  assert.equal(Boolean(f.item().disabled), false)
  assert.equal(f.button('最新稳定版').props.disabled, false)
  assert.equal(f.button('最新预览版').props.disabled, false)
  assert.ok(f.render().some(node => node.props.role === 'alert' && node.props.children.includes('npm EACCES')))
  assert.equal(f.calls.filter(call => call.command === 'unfreeze').length, 0)
  f.button('最新稳定版').props.onClick(); await flush()
  assert.equal(f.button('最新稳定版').props.disabled, true)
})

for (const bridge of [true,false]) {
  test(`updates proceed with an unsupported or absent UI state bridge (${bridge})`, async () => {
    const f = fixture({ bridge, check: async () => ({ current: '0.1.5-rc.2', ...tags }), capture: async () => { throw Error('snapshot-form-unsupported') } })
    f.openDialog(); await flush(); f.selectTab('dsh')
    f.button('最新稳定版').props.onClick(); await flush()
    assert.equal(f.updateCalls().length, 2)
    assert.equal(f.button('最新稳定版').props.disabled, true)
    assert.equal(f.calls.some(call=>call.command==='capture'||call.command==='unfreeze'),false)
    assert.equal(f.render().some(node => node.props.role === 'alert'),false)
  })
}

test('ordinary browsers do not offer a desktop package update', async () => {
  const f = fixture({ host: false })
  f.openMore()
  assert.equal(f.item(), undefined)
})

test('each reopen refreshes both results, and pending checks survive closing', async () => {
  const desktop = deferred(), dsh = deferred()
  const f = fixture({ checkDesktop: () => desktop.promise, check: () => dsh.promise })
  f.openDialog(); f.closeDialog(); f.openDialog()
  assert.equal(f.desktopCalls().length, 1)
  assert.equal(f.updateCalls().length, 1)
  desktop.resolve(desktopRelease); dsh.resolve({ current: tags.latest, ...tags }); await flush()
  f.closeDialog(); f.openDialog()
  assert.equal(f.desktopCalls().length, 2)
  assert.equal(f.updateCalls().length, 2)
  await flush()
})

test('a failed desktop check leaves dsh usable and retries only the selected component', async () => {
  let attempts = 0
  const f = fixture({ checkDesktop: async () => {
    if (++attempts === 1) throw Error('GitHub unavailable')
    return desktopRelease
  } })
  f.openDialog(); await flush()
  assert.equal(f.status(), '软件更新检测失败')
  assert.ok(f.render().some(node => node.props.role === 'alert' && node.props.children.includes('GitHub unavailable')))
  f.selectTab('dsh')
  assert.equal(f.status(), 'dsh 已是最新版')
  assert.equal(f.button('最新预览版').props.disabled, false)
  f.selectTab('desktop')
  const retry = f.button('重新检测').props.onClick
  retry(); retry(); await flush()
  assert.equal(f.desktopCalls().length, 2)
  assert.equal(f.updateCalls().length, 1)
  assert.equal(f.status(), '发现新版本')
})

test('desktop release details, empty results and current versions render distinct states', async () => {
  for (const [release, status, button] of [
    [desktopRelease.release, '发现新版本', '前往下载'],
    [{ ...desktopRelease.release, updateAvailable: false }, '当前已是最新版本', '查看发布页'],
    [null, '暂无已发布版本', null],
  ]) {
    const f = fixture({ checkDesktop: async () => ({ current: '0.1.0', release }) })
    f.openDialog(); await flush()
    assert.equal(f.status(), status)
    if (button) assert.equal(f.button(button).props.disabled, false)
    else assert.equal(f.button('前往下载'), undefined)
    assert.ok(f.render().some(node => node.type === 'code' && node.props.children.includes('0.1.0')))
    if (release) assert.ok(f.render().some(node => node.props.children.includes(release.notes)))
  }
})

test('release opening is explicit, exclusive and recovers from errors without losing check results', async () => {
  const pending = deferred()
  const f = fixture({ openRelease: () => pending.promise })
  f.openDialog(); await flush()
  assert.equal(f.calls.some(call => call.command === 'open_desktop_release'), false)
  const open = f.button('前往下载').props.onClick
  open(); open()
  const calls = f.calls.filter(call => call.command === 'open_desktop_release')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].args.url, desktopRelease.release.url)
  assert.equal(f.button('正在打开…').props.disabled, true)
  pending.reject(Error('browser unavailable')); await flush()
  assert.equal(f.status(), '发现新版本')
  assert.equal(f.button('前往下载').props.disabled, false)
  assert.ok(f.render().some(node => node.props.role === 'alert' && node.props.children.includes('browser unavailable')))
})

test('the desktop update downloads in-app with progress and installs only after confirmation', async () => {
  const pending = deferred()
  let attempts = 0
  const f = fixture({ checkDesktop: async () => downloadable, downloadDesktop: () => pending.promise,
    installDesktop: async () => { if (++attempts === 1) throw Error('dsh-update-sessions-running') } })
  f.openDialog(); await flush()
  const click = f.button('下载更新').props.onClick
  click(); click()
  const downloads = f.calls.filter(call => call.command === 'download_desktop_update')
  assert.equal(downloads.length, 1)
  const { args } = downloads[0]
  assert.equal(args.source, null)
  assert.equal(args.targetVersion, '0.2.0')
  assert.equal(args.url, undefined)
  assert.equal(f.status(), '正在测试下载速度…')
  args.onProgress.onmessage({ source: 'ghproxy.net', received: 524288, bytesPerSecond: 1048576 })
  assert.equal(f.status(), '正在下载更新…')
  assert.equal(f.render().find(node => node.type === 'progress').props.value, 524288)
  assert.ok(f.render().some(node => node.props.children.includes('ghproxy.net')))
  f.closeDialog(); f.openDialog()
  assert.equal(f.desktopCalls().length, 1)
  pending.resolve('ghproxy.net'); await flush()
  assert.equal(f.status(), '更新包已校验')
  f.closeDialog(); f.openDialog()
  assert.equal(f.desktopCalls().length, 1)
  assert.equal(attempts, 0)
  const install = f.button('安装并重启').props.onClick
  install(); install(); await flush()
  assert.equal(attempts, 1)
  assert.ok(f.render().some(node => node.props.role === 'alert' && node.props.children.includes('会话正在运行，请在任务结束后安装更新。')))
  f.button('安装并重启').props.onClick(); await flush()
  assert.equal(attempts, 2)
  assert.equal(f.status(), '正在保存会话并重启…')
  assert.equal(f.calls.some(call => call.command === 'open_desktop_release'), false)
})

test('manual source selection, cancellation and retry retain the current release', async () => {
  const pending = deferred()
  let attempts = 0
  const f = fixture({ checkDesktop: async () => downloadable,
    downloadDesktop: async args => {
      assert.equal(args.source, 'GitHub')
      if (++attempts === 1) return pending.promise
      throw Error('更新包校验失败，请更换下载源或重新检测。')
    },
    cancelDesktop: args => {
      assert.equal(args.requestId, f.calls.find(call => call.command === 'download_desktop_update').args.requestId)
      pending.reject('更新已取消。')
    } })
  f.openDialog(); await flush()
  const sourceMenu = () => f.render().find(node => node.type === 'Menu' && node.props.anchor.props['aria-label'] === '下载源')
  assert.equal(sourceMenu().props.selectedId, 'auto')
  sourceMenu().props.anchor.props.onClick()
  assert.equal(sourceMenu().props.open, true)
  sourceMenu().props.onSelect('GitHub')
  assert.equal(sourceMenu().props.open, false)
  assert.equal(sourceMenu().props.selectedId, 'GitHub')
  f.button('下载更新').props.onClick()
  assert.equal(sourceMenu(), undefined)
  f.button('取消下载').props.onClick(); await flush()
  assert.equal(f.status(), '发现新版本')
  assert.equal(sourceMenu().props.selectedId, 'GitHub')
  assert.equal(f.render().some(node => node.props.role === 'alert'), false)
  f.button('下载更新').props.onClick(); await flush()
  assert.equal(attempts, 2)
  assert.ok(f.render().some(node => node.props.role === 'alert' && node.props.children.includes('更新包校验失败，请更换下载源或重新检测。')))
  assert.equal(f.button('安装并重启'), undefined)
  assert.equal(f.button('下载更新').props.disabled, false)
})

test('tabs support arrow and Home/End navigation with associated panels', async () => {
  const f = fixture()
  f.openDialog(); await flush()
  for (const [key, next] of [['ArrowRight', 'dsh'], ['Home', 'desktop'], ['End', 'dsh'], ['ArrowLeft', 'desktop']]) {
    const active = f.tab('desktop').props['aria-selected'] ? 'desktop' : 'dsh'
    let prevented = false
    f.tab(active).props.onKeyDown({ key, preventDefault() { prevented = true } })
    assert.equal(prevented, true)
    assert.equal(f.tab(next).props['aria-selected'], true)
    assert.equal(f.tab(next).props.tabIndex, 0)
    assert.equal(f.focused.at(-1), f.tab(next).props.id)
    const panel = f.render().find(node => node.props.id === f.tab(next).props['aria-controls'])
    assert.equal(panel.props.hidden, false)
    assert.equal(panel.props['aria-labelledby'], f.tab(next).props.id)
  }
  assert.equal(f.desktopCalls().length, 1)
  assert.equal(f.updateCalls().length, 1)
})

function activityFixture() {
  let snapshot = { phase: 'ready', ids: ['foreground', 'background'], byId: {
    foreground: { running: false }, background: { running: true },
  } }
  const scheduled = new Set()
  const timers = { setTimeout: fn => { scheduled.add(fn); return fn }, clearTimeout: fn => scheduled.delete(fn) }
  const sessions = { refresh: async () => {}, list: { getSnapshot: () => snapshot } }
  return { sessions, timers, set: next => { snapshot = next },
    running: (id, running) => { snapshot.byId[id].running = running },
    tick: async () => { for (const fn of [...scheduled]) fn(); await flush() }, scheduled }
}

test('host activity includes detached agents and fails closed on unsupported state or disposal', () => {
  const listeners = new Map(), reports = []
  let agents = [{ status: 'idle' }, { status: 'running', detached: true }]
  const off = observeUpdateActivity({ agents: { list: () => agents }, on: (event, fn) => {
    listeners.set(event, fn); return () => listeners.delete(event)
  } }, running => reports.push(running))
  assert.deepEqual(reports, [true])
  agents[1].status = 'idle'; listeners.get('agent/status')()
  assert.deepEqual(reports, [true, false])
  agents.push({ status: 'running' }); listeners.get('agent/created')()
  assert.equal(reports.at(-1), true)
  agents = [{ status: 'unknown' }]; listeners.get('agent/status')()
  assert.equal(reports.at(-1), null)
  agents = []; listeners.get('agent/disposed')()
  assert.equal(reports.at(-1), false)
  off()
  assert.equal(reports.at(-1), null)
  assert.equal(listeners.size, 0)
})

test('native activity blocks an idle-looking catalog and late native admission resumes waiting', async () => {
  const activity = activityFixture()
  activity.running('background', false)
  let running = true, installs = 0
  const f = fixture({ ...activity, check: async () => ({ current: '0.1.5-rc.2', ...tags }),
    nativeActivity: async () => running,
    install: async () => { if (++installs === 1) throw Error('dsh-update-sessions-running') },
  })
  f.openDialog(); await flush(); f.selectTab('dsh')
  f.button('最新稳定版').props.onClick(); await flush()
  assert.equal(f.status(), '等待会话结束后更新…')
  assert.equal(f.calls.some(call => call.command === 'capture'), false)
  running = false; await activity.tick()
  assert.equal(installs, 1)
  assert.equal(f.status(), '等待会话结束后更新…')
  assert.equal(f.calls.filter(call => call.command === 'unfreeze').length, 0)
  await activity.tick()
  assert.equal(installs, 2)
  assert.equal(f.status(), '正在更新 dsh…')
})

test('waits for every session without freezing input, then installs once', async () => {
  const activity = activityFixture()
  const f = fixture({ ...activity, check: async () => ({ current: '0.1.5-rc.2', ...tags }) })
  f.openDialog(); await flush(); f.selectTab('dsh')
  const install = f.button('最新稳定版').props.onClick
  install(); install(); await flush()
  assert.equal(f.status(), '等待会话结束后更新…')
  assert.equal(f.calls.some(call => call.command === 'capture'), false)
  assert.equal(f.updateCalls().length, 1)
  activity.running('foreground', true)
  activity.running('background', false)
  await activity.tick()
  assert.equal(f.calls.some(call => call.command === 'capture'), false, 'a different running session still blocks')
  activity.running('foreground', false)
  await activity.tick()
  assert.equal(f.updateCalls().filter(call => call.command === 'install_dsh_update').length, 1)
  assert.equal(f.calls.filter(call => call.command === 'capture').length, 0)
})

test('a session starting at native admission resumes waiting without UI capture', async () => {
  const activity = activityFixture()
  activity.running('background', false)
  let installs = 0
  const f = fixture({ ...activity, check: async () => ({ current: '0.1.5-rc.2', ...tags }), install: async () => {
    if (++installs === 1) { activity.running('background', true); throw Error('dsh-update-sessions-running') }
  } })
  f.openDialog(); await flush(); f.selectTab('dsh')
  f.button('最新稳定版').props.onClick(); await flush()
  assert.equal(f.status(), '等待会话结束后更新…')
  assert.equal(f.calls.filter(call => call.command === 'unfreeze').length, 0)
  assert.equal(installs, 1)
  activity.running('background', false)
  await activity.tick()
  assert.equal(installs, 2)
  assert.equal(f.calls.some(call=>call.command==='capture'),false)
})

test('cancel waiting clears the timer and never installs later', async () => {
  const activity = activityFixture()
  const f = fixture({ ...activity, check: async () => ({ current: '0.1.5-rc.2', ...tags }) })
  f.openDialog(); await flush(); f.selectTab('dsh')
  f.button('最新稳定版').props.onClick(); await flush()
  f.button('取消等待').props.onClick(); await flush()
  assert.equal(activity.scheduled.size, 0)
  activity.running('background', false)
  await activity.tick()
  assert.equal(f.updateCalls().length, 1)
  assert.equal(f.button('最新稳定版').props.disabled, false)
  f.button('最新稳定版').props.onClick(); await flush()
  assert.equal(f.updateCalls().length, 2, 'a fresh explicit request still works')
})

for (const state of ['pending', 'missing-row', 'disconnected']) {
  test(`unknown session state (${state}) never permits installation`, async () => {
    const activity = activityFixture()
    if (state === 'pending') activity.set({ phase: 'pending', ids: [], byId: {} })
    if (state === 'missing-row') activity.set({ phase: 'ready', ids: ['missing'], byId: {} })
    if (state === 'disconnected') activity.sessions.refresh = async () => { throw Error('disconnected') }
    const f = fixture({ ...activity, check: async () => ({ current: '0.1.5-rc.2', ...tags }) })
    f.openDialog(); await flush(); f.selectTab('dsh')
    f.button('最新稳定版').props.onClick(); await flush()
    assert.equal(f.status(), 'dsh 更新失败')
    assert.equal(f.calls.some(call => call.command === 'capture'), false)
    assert.equal(f.updateCalls().length, 1)
  })
}
