/* Keep DSH's client roster intact for HMR. Only the UI contributions below
 * have a shorter lifetime than their owning client module. A Cordis child
 * owns its slots, listeners, nested injections and async cleanup together. */
;(function () {
  'use strict'
  const root = document.documentElement
  const vanilla = () => root.getAttribute('data-dsh-ui') === 'vanilla'
  const host = window.__DSH_DESKTOP_BOOT_HOST__ || window.__TAURI__?.core?.invoke
  const clients = new Set()
  let switching

  function syncStyles() {
    for (const [style, kind] of window.__DSH_UI_STYLES__ || []) {
      // Only a decorationless native window needs a caption in vanilla.
      if (style?.tagName === 'STYLE') style.disabled = vanilla() && !(kind === 'chrome' && host)
    }
  }
  function activate(client) {
    if (!client.child && client.original === vanilla()) {
      client.child = client.ctx.inject(client.inject, child => client.install(child))
    }
  }
  function deactivate(client) {
    const child = client.child
    client.child = null
    return child?.dispose()
  }
  function mount(ctx, inject, install, original = false) {
    const client = { ctx, inject, install, original }
    clients.add(client)
    if (!switching) activate(client)
    return () => {
      clients.delete(client)
      return deactivate(client)
    }
  }
  function sync() {
    syncStyles()
    if (switching) return
    const retiring = [...clients].filter(client => client.child && client.original !== vanilla())
    if (!retiring.length) {
      for (const client of clients) activate(client)
      return
    }
    // Both inventory implementations own the same tab. Wait for all old
    // registrations to leave, then read the latest mode even on rapid clicks.
    switching = Promise.allSettled(retiring.map(deactivate)).then(() => {
      switching = null
      sync()
    })
  }
  window.__DSH_UI_MODE__ = { mount }
  document.addEventListener('dsh-desktop:ui-mode', sync)
  syncStyles()

  const desktop = new Set([
    '@dsh-desktop/account-popover', '@dsh-desktop/directory-picker',
    '@dsh-desktop/plugin-control', '@dsh-desktop/remote-control',
    '@dsh-desktop/session-jobs', '@dsh-desktop/session-links',
    '@dsh-desktop/sidebar-archive',
    '@dsh-desktop/sidebar-terminal',
    // The desktop patch opts the web profile into this upstream plugin.
    '@deepseek-ai/dsh-client-ui-sidebar-browser',
  ])
  const inventory = '@deepseek-ai/dsh-client-ui-settings-plugin-inventory'
  function scoped(registration) {
    const original = registration.id === inventory
    if (registration.chunk || (!original && !desktop.has(registration.id))) return registration
    return { ...registration, factory: function DshUiModeFactory(require) {
      const plugin = registration.factory(require)
      if (typeof plugin?.apply !== 'function') return plugin
      return Object.assign(Object.create(Object.getPrototypeOf(plugin)), plugin, {
        apply(ctx, config) {
          return mount(ctx, plugin.inject, child => plugin.apply.call(plugin, child, config), original)
        },
      })
    } }
  }

  // DSH first queues parser-loaded registrations. create() drains them and
  // replaces load() with the live handler used for application bundles and HMR.
  const loader = window.__ModuleLoader__
  if (!loader?.load) return
  function wrapLive() {
    const load = loader.load
    loader.load = registration => load.call(loader, scoped(registration))
  }
  if (loader.mode === 'queue' && typeof loader.create === 'function') {
    const create = loader.create
    loader.create = function (...args) {
      loader.create = create
      const queue = loader.pendingQueue
      for (let i = 0; i < queue.length; i++) queue[i] = scoped(queue[i])
      const modules = create.apply(this, args)
      wrapLive()
      return modules
    }
  } else wrapLive()
})()
