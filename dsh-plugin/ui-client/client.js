/**
 * Browser half of the desktop appearance settings plugin.
 *
 * Adds an **外观** section to DSH's settings, holding the theme, font-size, and
 * animation controls. Loaded from the desktop app's own directory by
 * `dsh-client-modules`, which scans Loader rows whose manifest declares
 * `dsh.client` — so it ships with the app and touches no DSH file.
 *
 * ## Why this is not compiled
 *
 * This is a **hand-authored client bundle**, not build output. The esbuild/tsdown
 * step `dsh-client-modules` normally expects exists to turn TypeScript and JSX
 * into the shape below; writing that shape directly removes a bundler from the
 * desktop app's toolchain. The cost is that JSX and TypeScript are unavailable
 * here, so components are built with `React.createElement`, aliased to `h`, and
 * the file must stay a classic-style factory rather than using module syntax.
 *
 * ## How state and updates work
 *
 * The app's own appearance row reads through a slot *store* and subscribes to the
 * client context's `theme/change` event; `ThemeRuntime` deliberately exposes no
 * subscription of its own (its reads are `getTheme()`, and continuous sync is
 * documented as going only through that event). This file follows the same
 * contract, using `useSyncExternalStore` over a local store so React re-renders
 * exactly when the theme revision changes.
 */

window.__ModuleLoader__.load({
  id: '@dsh-desktop/appearance',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    
  const t = (source, values) => window.__DSH_I18N__?.t(source, values) ?? (typeof source === 'string' ? source.replace(/\{(\w+)\}/g, (match, key) => values?.[key] ?? match) : source)
  const useLocale = React => window.__DSH_I18N__?.use(React)
var React = require('react')

    /**
     * The app's own UI primitives, for the font-size selector's menu.
     *
     * 通用设置 renders a settings row's value selector as the `Menu` primitive
     * wrapping a pill button, and this section's font-size control now does the
     * same, so its popup is the same surface every other selector in the window
     * opens rather than the engine's native list — see {@link FontSizeRow}.
     *
     * RESOLVED GUARDED, and the guard must catch rather than propagate: the word is
     * a platform seed resolved through `require`, not a cordis service (see
     * `sidebar-terminal/client.js` for the same read), and a page whose module
     * table lacks it must still get the section — with the font-size control
     * degraded to the native `<select>` fallback — rather than the plugin failing
     * to load at all.
     */
    var Menu = null
    var ChevronDown = null
    var Tooltip = null
    var Switch = null
    try {
      var primitives = require('@deepseek-ai/dsh-client-ui-primitives')
      if (primitives && typeof primitives.Menu === 'function') Menu = primitives.Menu
      ChevronDown = primitives?.IconChevronDownOutlineRegular
      if (primitives && typeof primitives.Tooltip === 'function') Tooltip = primitives.Tooltip
      if (primitives && typeof primitives.Switch === 'function') Switch = primitives.Switch
    } catch (error) {
      // Logged rather than swallowed: a silent fallback would look like a styling
      // choice, when it means the selector's menu has degraded to the native list.
      console.warn('desktop-appearance: UI primitives unavailable: ' + String(error))
    }

    /** `createElement` shorthand; no JSX is available in a hand-built bundle. */
    var h = React.createElement

    /** Attach DSH's Tooltip to upstream-owned rows without replacing their DOM
     * or handlers. The native component owns the bubble, delay and positioning. */
    function createTriggerMenuTooltips() {
      var selector = '[data-trigger-menu] [role="option"]'
      var Anchor = React.forwardRef(function Anchor(props, ref) {
        var row = props.row
        var handlers = React.useRef(props)
        handlers.current = props
        React.useLayoutEffect(function () {
          ref(row)
          var events = { mouseenter: 'onMouseEnter', mouseleave: 'onMouseLeave', click: 'onClick', focus: 'onFocus', blur: 'onBlur' }
          var listeners = Object.entries(events).map(function (entry) {
            var listener = function (event) { handlers.current[entry[1]]?.(event) }
            row.addEventListener(entry[0], listener)
            return function () { row.removeEventListener(entry[0], listener) }
          })
          // A menu can finish mounting while the pointer is already over a row.
          if (row.matches(':hover')) handlers.current.onMouseEnter?.()
          return function () { listeners.forEach(function (off) { off() }); ref(null) }
        }, [row, ref])
        return null
      })

      return function TriggerMenuTooltips() {
        var state = React.useState([]), rows = state[0], setRows = state[1]
        React.useEffect(function () {
          var keys = new WeakMap(), nextKey = 0
          function sync() {
            var next = document.documentElement.getAttribute('data-dsh-ui') === 'vanilla' ? [] :
              Array.from(document.querySelectorAll(selector)).filter(function (row) {
                return !row.closest('[data-dsh-ghost]') && !row.hasAttribute('title') && !row.hasAttribute('aria-describedby')
              }).map(function (row) {
                if (!keys.has(row)) keys.set(row, ++nextKey)
                var label = Array.from(row.querySelectorAll('[class*="_itemName"], [class*="_itemAlias"], [class*="_itemDescription"]'))
                  .map(function (node) { return node.textContent.trim() }).filter(Boolean).join('\n')
                return { row: row, key: keys.get(row), label: label }
              }).filter(function (entry) { return entry.label })
            setRows(function (previous) {
              return previous.length === next.length && previous.every(function (entry, i) {
                return entry.row === next[i].row && entry.label === next[i].label
              }) ? previous : next
            })
          }
          var observer = new MutationObserver(function (records) {
            if (records.some(function (record) {
              var target = record.target.nodeType === 1 ? record.target : record.target.parentElement
              if (target?.closest('[data-trigger-menu]')) return true
              return Array.from(record.addedNodes).concat(Array.from(record.removedNodes)).some(function (node) {
                return node.nodeType === 1 && (node.matches('[data-trigger-menu]') || node.querySelector('[data-trigger-menu]'))
              })
            })) sync()
          })
          observer.observe(document.body, { childList: true, subtree: true, characterData: true,
            attributes: true, attributeFilter: ['data-dsh-ghost', 'title', 'aria-describedby'] })
          document.addEventListener('dsh-desktop:ui-mode', sync)
          sync()
          return function () { observer.disconnect(); document.removeEventListener('dsh-desktop:ui-mode', sync) }
        }, [])
        return h(React.Fragment, null, rows.map(function (entry) {
          return h(Tooltip, { key: entry.key, label: entry.label, portal: true, side: 'top', delayMs: 500, focusDelayMs: 500 },
            h(Anchor, { row: entry.row }))
        }))
      }
    }

    /** Settings services differ across DSH versions and are acquired in apply. */
    var inject = ['slots', 'theme']

    /**
     * The font-size choices the select offers, in px.
     *
     * The range is wider than the theme runtime's own on both ends — see
     * {@link FONT_NATIVE_MIN} — which is why this plugin, not the runtime, owns
     * the two ends of it.
     */
    var FONT_MIN = 10
    var FONT_MAX = 18

    /**
     * The bounds the legacy `theme.setFontSize(px)` accepts.
     *
     * The runtime throws outside 12..17 — its guard and the `ui-theme` schema
     * (`Schema.number().step(1).min(12).max(17)`) agree on the pair — so a choice
     * below the floor or above the ceiling cannot be routed through it. Those
     * choices are applied by this plugin directly to the CSS variable the app's
     * own presenter writes, and persisted in this plugin's settings namespace;
     * see {@link isFontSizeOverride}.
     */
    var FONT_NATIVE_MIN = 12
    var FONT_NATIVE_MAX = 17

    /** The fallback when neither the runtime nor an override names a size. */
    var FONT_DEFAULT = 14

    /** New runtimes expose content size as fontSizes.text; older ones use fontSize. */
    function readThemeFontSize(snapshot) {
      var value = snapshot && (snapshot.fontSizes ? snapshot.fontSizes.text : snapshot.fontSize)
      return Number.isFinite(value) && value > 0 ? value : FONT_DEFAULT
    }

    /**
     * The body variable carrying the user's content font size.
     *
     * The app's ThemePresenter writes it from every theme snapshot it applies
     * (`body.style.setProperty('--dsh-content-font-size', …)`), and every content
     * surface reads it (`var(--dsh-content-font-size, 14px)`), so writing it here
     * is exactly the application path the app itself uses — which is what makes
     * an out-of-bounds choice indistinguishable from a native one once written.
     */
    var CONTENT_FONT_SIZE_VARIABLE = '--dsh-content-font-size'

    /**
     * Whether a size must bypass the theme runtime and be applied by this plugin.
     *
     * True exactly for the integer choices inside {@link FONT_MIN}..{@link
     * FONT_MAX} that fall outside the runtime's own 12..17 — 10, 11, and 18 today.
     *
     * @param px - the candidate size.
     * @returns whether {@link writeContentFontSize}, not `theme.setFontSize`, owns it.
     */
    function isFontSizeOverride(px) {
      return (
        Number.isInteger(px) &&
        px >= FONT_MIN &&
        px <= FONT_MAX &&
        (px < FONT_NATIVE_MIN || px > FONT_NATIVE_MAX)
      )
    }

    /**
     * The `<html>` attribute carrying the live UI mode.
     *
     * This is the single value the CSS tier (`ui-overlay/theme.css`) and the DOM
     * tier (`ui-overlay/dom.js`) both read, so it is the one thing that has to
     * agree across all three files. The host half of the overlay
     * (`desktop-ui.mjs`) publishes it before first paint; this plugin owns it
     * afterwards.
     */
    var MODE_ATTRIBUTE = 'data-dsh-ui'

    /** The value meaning "the unmodified frontend". */
    var VANILLA = 'vanilla'

    /** The value meaning "apply this app's overlay". */
    var DESKTOP = 'desktop'

    /**
     * Event naming a mode the user asked for. Detail: `{ mode }`.
     *
     * Dispatched on `document` by the title bar's 更多 menu. Two independent
     * listeners care, and neither may depend on the other:
     *
     *   - this plugin, which persists the choice in the settings document, and
     *   - `ui-overlay/dom.js`, which re-runs its pass at once rather than waiting
     *     for its 2s steady-state poll.
     *
     * A document event rather than a shared service because the two consumers
     * live in different worlds: the title bar is a client plugin, and the DOM
     * tier is an injected classic script with no access to cordis at all.
     */
    var REQUEST_EVENT = 'dsh-desktop:set-ui-mode'

    /**
     * Event announcing a mode that was applied. Detail: `{ mode }`.
     *
     * Dispatched by this plugin — the persistence owner — whenever the mode
     * changes, from any cause: the startup read, a write from the settings
     * document, or a handled {@link REQUEST_EVENT}. The title bar listens so its
     * menu label follows, and `dom.js` listens so it can re-pass immediately.
     */
    var CHANGE_EVENT = 'dsh-desktop:ui-mode'

    /**
     * Theme options, with the OS-following choice first.
     *
     * Order is a deliberate departure from the app's own row, which lists
     * Light, Dark, System.
     */
    var THEME_OPTIONS = [
      { id: 'system', get label() { return t('跟随系统') } },
      { id: 'light', get label() { return t('浅色') } },
      { id: 'dark', get label() { return t('深色') } },
    ]

    var COLOR_SCHEME_ATTRIBUTE = 'data-dsh-color-scheme'
    var COLOR_SCHEME_OPTIONS = [
      { id: 'default', get label() { return t('默认') }, swatch: '#4176E6' },
      { id: 'blue', get label() { return t('经典蓝') }, swatch: '#3F5D9C' },
      { id: 'teal', get label() { return t('雾海青') }, swatch: '#31675D' },
      { id: 'moss', get label() { return t('苔原绿') }, swatch: '#4E6544' },
      { id: 'violet', get label() { return t('暮光紫') }, swatch: '#6B5681' },
      { id: 'amber', get label() { return t('纸墨琥珀') }, swatch: '#765D3A' },
      { id: 'rose', get label() { return t('玫瑰灰') }, swatch: '#845665' },
    ]
    function colorScheme(value) {
      return COLOR_SCHEME_OPTIONS.some(function (option) { return option.id === value }) ? value : 'default'
    }
    function applyColorScheme(value) {
      if (document.documentElement.getAttribute(MODE_ATTRIBUTE) === VANILLA) {
        document.documentElement.removeAttribute(COLOR_SCHEME_ATTRIBUTE)
        return
      }
      document.documentElement.setAttribute(COLOR_SCHEME_ATTRIBUTE, colorScheme(value))
    }

    /** The animation preference this overlay owns. */
    var ANIMATION_OPTIONS = [
      { id: 'system', get label() { return t('跟随系统') } },
      { id: 'on', get label() { return t('开启') } },
      { id: 'off', get label() { return t('关闭') } },
    ]

    var REASONING_CONTROL_OPTIONS = [
      { id: 'select', get label() { return t('选择列表') } },
      { id: 'slider', get label() { return t('滑块') } },
    ]
    function reasoningControl(section) { return section?.reasoningControl === 'slider' ? 'slider' : 'select' }

    function selectedSessionId(list) {
      if (list.current != null) return list.current
      return Object.keys(list.byId || {}).find(function (id) { return (list.byId[id].retainedBy?.mainView || 0) > 0 })
    }

    // Replace the root menu's effort row with an inline panel. Read and write
    // through the same session directory as the original model picker.
    function installReasoningMenu(store, ctx) {
      if (typeof MutationObserver === 'undefined') return function () {}
      var entry = null, disposed = false, frame = 0, directory = null, offDirectory = function () {}
      var triggerSelector = '[data-slot="conversation.input.model"] button[aria-expanded="true"][aria-controls]'
      function modelState() {
        var sessionId = selectedSessionId(ctx.sessions.list.getSnapshot())
        if (!sessionId || ctx.sessions.subagentAddress?.(sessionId) !== undefined) return null
        var owner = ctx.modelDirectories.directoryFor(sessionId)
        var state = owner.store.getSnapshot(), selection = state.current
        if (!selection) return null
        var group = state.groups.find(function (group) { return group.id === selection.provider })
        var model = group?.models.find(function (model) { return model.id === selection.model })
        if (!model?.reasoning) return null
        var reasoning = model.reasoning
        var options = reasoning.efforts.map(function (level) { return { id: level.id, name: level.name } })
        if (reasoning.defaultEffort === undefined) options.unshift({ id: undefined, name: t('提供商默认') })
        var effective = selection.reasoningEffort ?? reasoning.defaultEffort
        return { owner: owner, sessionId: sessionId, selection: selection, options: options,
          selected: options.findIndex(function (option) { return option.id === effective }),
          // Like the native effort rows, a background catalog refresh must not
          // discard a drag while the current model's known levels remain valid.
          busy: state.pending !== null }
      }
      function watchDirectory(next) {
        if (directory === next) return
        offDirectory()
        directory = next
        offDirectory = next ? next.store.subscribe(schedule) : function () {}
      }
      function element(tag, className, text) {
        var node = document.createElement(tag)
        if (className) node.className = className
        if (text !== undefined) node.textContent = text
        return node
      }
      function clear() {
        if (!entry) return
        var previous = entry
        entry = null
        previous.menu.removeEventListener('focusin', previous.onFocus)
        previous.menu.removeEventListener('keydown', previous.onKeyDown, true)
        previous.menu.removeAttribute('data-dsh-reasoning-slider')
        previous.effortRow.removeAttribute('data-dsh-reasoning-row')
        previous.modelRow.removeAttribute('data-dsh-reasoning-model')
        previous.modelRow.setAttribute('role', 'menuitem')
        if (!previous.menu.querySelector(':scope > [role="menu"]')) previous.menu.setAttribute('role', previous.role)
        if (previous.root.contains(document.activeElement) && previous.effortRow.isConnected) {
          previous.effortRow.focus({ preventScroll: true })
        }
        previous.root.remove()
        if (previous.menu.isConnected) previous.menu.dispatchEvent(new Event('scroll'))
      }
      function attach(menu, trigger, rows) {
        clear()
        var root = element('div', 'dshReasoning')
        root.setAttribute('role', 'group')
        var heading = element('div', 'dshReasoning__heading')
        var title = element('span', 'dshReasoning__title', t('推理等级'))
        var value = element('output', 'dshReasoning__value')
        var track = element('div', 'dshReasoning__track')
        track.setAttribute('aria-hidden', 'true')
        var range = element('div', 'dshReasoning__range')
        var thumb = element('div', 'dshReasoning__thumb')
        thumb.setAttribute('aria-hidden', 'true')
        var input = element('input')
        input.type = 'range'
        input.min = '0'
        input.step = '1'
        input.setAttribute('aria-label', t('推理等级'))
        input.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight Home End')
        var labels = element('div', 'dshReasoning__labels')
        labels.setAttribute('aria-hidden', 'true')
        var error = element('p', 'dshReasoning__error')
        error.setAttribute('role', 'alert')
        error.hidden = true
        heading.append(title, value)
        range.append(track, input, thumb)
        root.append(heading, range, labels, error)
        menu.append(root)
        entry = { menu: menu, trigger: trigger, root: root, modelRow: rows[0], effortRow: rows[1],
          input: input, value: value, title: title, error: error,
          track: track, labels: labels, selected: -1, signature: '', editing: false, saving: false,
          role: menu.getAttribute('role') || 'menu' }
        var current = entry
        function preview() {
          var index = Number(input.value)
          var name = current.options[index]?.name || ''
          if (value.textContent !== name) {
            var text = element('span', 'dshReasoning__valueText', name)
            if (current.previewIndex !== undefined) {
              text.setAttribute('data-changing', '')
              text.style.setProperty('--dsh-reasoning-value-offset', index < current.previewIndex ? '-6px' : '6px')
            }
            value.replaceChildren(text)
          }
          current.previewIndex = index
          input.setAttribute('aria-valuetext', name)
          // Match the native 28px thumb's center, including both endpoints.
          var progress = index / Math.max(1, current.options.length - 1)
          root.style.setProperty('--dsh-reasoning-position', String(progress))
          root.style.setProperty('--dsh-reasoning-progress', 'calc(' + (progress * 100) + '% + ' + (14 - 28 * progress) + 'px)')
          Array.from(track.children).forEach(function (tick, i) { tick.dataset.filled = i <= index ? 'true' : 'false' })
          Array.from(labels.children).forEach(function (label, i) { label.dataset.selected = i === index ? 'true' : 'false' })
        }
        current.preview = preview
        function beginEditing(event) {
          // A save can settle before its scheduled paint. Start from the live
          // selection so that paint cannot mistake a new drag for stale input.
          var latest = modelState()
          if (!latest || latest.owner !== current.owner || latest.busy || current.saving
            || latest.selection.provider !== current.selection.provider || latest.selection.model !== current.selection.model) {
            event.preventDefault()
            schedule()
            return false
          }
          current.selected = latest.selected
          current.busy = false
          current.editing = true
          return true
        }
        async function commit() {
          current.editing = false
          root.removeAttribute('data-dragging')
          if (entry !== current || input.disabled || current.saving) return
          var latest = modelState(), option = current.options[Number(input.value)]
          if (!latest || latest.owner !== current.owner || latest.busy || !option
            || latest.selection.provider !== current.selection.provider || latest.selection.model !== current.selection.model
            || !latest.options.some(function (item) { return item.id === option.id })) { schedule(); return }
          if (latest.options[latest.selected]?.id === option.id) return
          current.saving = true
          current.error.hidden = true
          root.setAttribute('aria-busy', 'true')
          input.setAttribute('aria-disabled', 'true')
          try {
            var selection = { provider: latest.selection.provider, model: latest.selection.model }
            if (option.id !== undefined) selection.reasoningEffort = option.id
            var result = await latest.owner.select(selection)
            if (!result?.ok) throw new Error(result?.error?.message || 'Reasoning selection refused')
          } catch (error) {
            if (entry === current) {
              current.error.textContent = t('推理等级保存失败，请重试。')
              current.error.hidden = false
            }
          } finally {
            current.saving = false
            schedule()
          }
        }
        input.addEventListener('pointerdown', function (event) {
          if (!beginEditing(event)) return
          root.setAttribute('data-dragging', '')
          input.setPointerCapture(event.pointerId)
        })
        input.addEventListener('input', preview)
        // Native change fires once on pointer release; keyboard commits on keyup.
        input.addEventListener('change', function () { if (!current.editing) commit() })
        input.addEventListener('pointerup', commit)
        input.addEventListener('pointercancel', function () {
          current.editing = false
          root.removeAttribute('data-dragging')
          input.value = String(current.selected)
          preview()
        })
        input.addEventListener('keydown', function (event) {
          if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
            event.stopPropagation()
            beginEditing(event)
          } else if (event.key === 'Escape') {
            current.editing = false
          } else if (event.key === 'Enter') {
            event.preventDefault(); event.stopPropagation(); commit()
          }
        })
        input.addEventListener('keyup', function () { if (current.editing) commit() })
        input.addEventListener('blur', function () { if (current.editing) commit() })
        current.onFocus = function (event) {
          if (event.target === current.effortRow && !input.disabled) input.focus({ preventScroll: true })
        }
        current.onKeyDown = function (event) {
          if (event.target === current.modelRow && ['Tab', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault(); event.stopPropagation(); input.focus({ preventScroll: true })
          } else if (event.target === input && event.key === 'Tab') {
            event.preventDefault(); event.stopPropagation()
            if (event.shiftKey) current.modelRow.focus({ preventScroll: true })
            else trigger.click()
          }
        }
        menu.addEventListener('keydown', current.onKeyDown, true)
        menu.addEventListener('focusin', current.onFocus)
        current.effortRow.setAttribute('data-dsh-reasoning-row', '')
        current.modelRow.setAttribute('data-dsh-reasoning-model', '')
        current.modelRow.setAttribute('role', 'button')
        menu.setAttribute('data-dsh-reasoning-slider', '')
        menu.setAttribute('role', 'group')
      }
      function sync() {
        frame = 0
        if (disposed) return
        var state = store.getState()
        if (state.ui === VANILLA || state.reasoningControl !== 'slider') { clear(); watchDirectory(null); return }
        var trigger = document.querySelector(triggerSelector)
        var menu = trigger && document.getElementById(trigger.getAttribute('aria-controls'))
        var rows = menu && !menu.closest('[data-dsh-ghost]') ? Array.from(menu.querySelectorAll(':scope > button[role="menuitem"], :scope > button[data-dsh-reasoning-model]')) : []
        var model = menu && rows.length === 2 ? modelState() : null
        watchDirectory(model?.owner || null)
        // Keep the native list for unknown selections or unsupported upstream
        // shapes; the model submenu is left entirely to the original picker.
        if (!model || model.selected < 0 || !model.options.length) { clear(); return }
        if (!entry || entry.menu !== menu || entry.effortRow !== rows[1] || entry.owner !== model.owner) attach(menu, trigger, rows)
        var current = entry
        var signature = JSON.stringify([model.selection.provider, model.selection.model, model.options])
        if (signature !== current.signature) {
          current.editing = false
          current.signature = signature
          current.error.hidden = true
          current.track.replaceChildren()
          current.labels.replaceChildren()
          model.options.forEach(function (option, i) {
            var tick = element('span', 'dshReasoning__tick')
            var progress = i / Math.max(1, model.options.length - 1)
            tick.style.left = 'calc(' + (progress * 100) + '% + ' + (14 - 28 * progress) + 'px)'
            current.track.append(tick)
            current.labels.append(element('span', '', option.name))
          })
        }
        if (current.selected !== model.selected) current.editing = false
        current.owner = model.owner
        current.options = model.options
        current.selection = model.selection
        current.busy = model.busy
        current.title.textContent = t('推理等级')
        current.root.setAttribute('aria-label', t('推理等级'))
        current.input.setAttribute('aria-label', t('推理等级'))
        current.selected = model.selected
        current.input.max = String(Math.max(1, model.options.length - 1))
        current.input.disabled = trigger.disabled || model.options.length < 2
        current.input.setAttribute('aria-disabled', String(current.input.disabled || model.busy || current.saving))
        current.root.setAttribute('aria-busy', String(model.busy || current.saving))
        if (!current.editing && !current.saving) current.input.value = String(model.selected)
        current.preview()
        // Upstream positioning measures the native list before we adapt it.
        // Its capturing scroll listener remeasures this menu after the swap.
        var measure = signature + current.error.hidden
        if (current.measured !== measure) {
          current.measured = measure
          menu.dispatchEvent(new Event('scroll'))
        }
      }
      function schedule() {
        if (!disposed && !frame) frame = requestAnimationFrame(sync)
      }
      var observer = new MutationObserver(function (records) {
        if (records.some(function (record) {
          var target = record.target.nodeType === 1 ? record.target : record.target.parentElement
          if (target?.closest('.dshReasoning')) return false
          if (target?.closest('[data-slot="conversation.input.model"]')) return true
          if (target === entry?.menu && record.type === 'childList') return true
          return Array.from(record.addedNodes).concat(Array.from(record.removedNodes)).some(function (node) {
            return node.nodeType === 1 && (node === entry?.menu || node.matches('[role="menu"], [role="menuitemradio"]') || node.querySelector('[role="menu"]'))
          })
        })) schedule()
      })
      observer.observe(document.body, { childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ['aria-expanded', 'aria-controls', 'aria-checked', 'aria-label', 'disabled'] })
      var off = store.subscribe(schedule)
      var offSessions = ctx.sessions.list.subscribe(schedule)
      schedule()
      return function () { disposed = true; observer.disconnect(); off(); offSessions(); offDirectory(); cancelAnimationFrame(frame); clear() }
    }

    var COMPOSER_MATERIAL_ATTRIBUTE = 'data-dsh-composer-material'
    var COMPOSER_MATERIAL_OPTIONS = [
      { id: 'glass', get label() { return t('毛玻璃') } },
      { id: 'frosted', get label() { return t('纯磨砂') } },
      { id: 'transparent', get label() { return t('透明') } },
      { id: 'opaque', get label() { return t('不透明') } },
    ]
    function composerMaterial(value) {
      return COMPOSER_MATERIAL_OPTIONS.some(function (option) { return option.id === value }) ? value : 'opaque'
    }
    var COMPOSER_TUNING = {
      transparent: { field: 'composerTransparency', get label() { return t('底色透明度') }, defaultValue: 20, variable: '--dsh-composer-transparent-tint' },
      frosted: { field: 'composerFrostedIntensity', get label() { return t('纯磨砂效果程度') }, defaultValue: 50, variable: '--dsh-composer-frosted-strength' },
      glass: { field: 'composerGlassIntensity', get label() { return t('毛玻璃效果程度') }, defaultValue: 50, variable: '--dsh-composer-glass-strength' },
    }
    var DIALOG_TUNING = {
      transparent: { field: 'dialogTransparency', get label() { return t('底色透明度') }, defaultValue: 20, variable: '--dsh-dialog-transparent-tint' },
      frosted: { field: 'dialogFrostedIntensity', get label() { return t('纯磨砂效果程度') }, defaultValue: 50, variable: '--dsh-dialog-frosted-strength' },
      glass: { field: 'dialogGlassIntensity', get label() { return t('毛玻璃效果程度') }, defaultValue: 50, variable: '--dsh-dialog-glass-strength' },
    }
    var POPUP_TUNING = {
      transparent: { field: 'popupTransparency', get label() { return t('底色透明度') }, defaultValue: 20, variable: '--dsh-popup-transparent-tint' },
      frosted: { field: 'popupFrostedIntensity', get label() { return t('纯磨砂效果程度') }, defaultValue: 50, variable: '--dsh-popup-frosted-strength' },
      glass: { field: 'popupGlassIntensity', get label() { return t('毛玻璃效果程度') }, defaultValue: 50, variable: '--dsh-popup-glass-strength' },
    }
    var MATERIAL_SURFACES = [
      { field: 'composerMaterial', attribute: COMPOSER_MATERIAL_ATTRIBUTE, tuning: COMPOSER_TUNING,
        get error() { return t('输入框/面板效果设置保存失败，请重试。') } },
      { field: 'dialogMaterial', attribute: 'data-dsh-dialog-material', tuning: DIALOG_TUNING,
        get error() { return t('Dialog 效果设置保存失败，请重试。') } },
      { field: 'popupMaterial', attribute: 'data-dsh-popup-material', tuning: POPUP_TUNING,
        get error() { return t('弹出层效果设置保存失败，请重试。') } },
    ]
    function materialSurface(field) {
      return MATERIAL_SURFACES.find(function (surface) {
        return surface.field === field || Object.values(surface.tuning).some(function (control) { return control.field === field })
      })
    }
    function validComposerSetting(field, value) {
      var surface = materialSurface(field)
      if (!surface) return false
      if (field === surface.field) return composerMaterial(value) === value
      return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100
    }
    function composerSettings(section) {
      var result = {}
      MATERIAL_SURFACES.forEach(function (surface) {
        result[surface.field] = composerMaterial(section && section[surface.field])
        Object.values(surface.tuning).forEach(function (control) {
          var value = section && section[control.field]
          result[control.field] = validComposerSetting(control.field, value) ? value : control.defaultValue
        })
      })
      return result
    }
    // Keep the native range in charge of input, keyboard and save events. The
    // decoration shares its 24px thumb travel, including the 0/100 endpoints.
    function SettingsRange(props) {
      var progress = (Number(props.value) - props.min) / (props.max - props.min)
      return h('span', { className: 'dshSettingRange', style: { '--dsh-range-progress': Math.max(0, Math.min(1, progress)) } },
        h('input', props),
        h('span', { className: 'dshSettingRange__visual', 'aria-hidden': 'true' },
          h('span', { className: 'dshSettingRange__rail' }),
          h('span', { className: 'dshSettingRange__fill' }),
          h('span', { className: 'dshSettingRange__ticks' }, [0, 25, 50, 75, 100].map(function (percent) {
            return h('i', { key: percent, style: { left: percent + '%' } })
          })),
          h('span', { className: 'dshSettingRange__thumb' })))
    }

    function ComposerMaterialSlider(props) {
      var surface = props.surface || MATERIAL_SURFACES[0]
      var material = props.state[surface.field]
      var control = surface.tuning[material]
      if (!control) return null
      var value = props.state[control.field]
      function save(event) { return props.save(control.field, Number(event.target.value)) }
      return h('div', { className: 'dshAppearance__materialTuning' },
        h('label', { className: 'dshAppearance__materialSlider' },
          h('span', null, control.label),
          h(SettingsRange, { type: 'range', min: 0, max: 100, step: 1, value: value,
            'aria-label': control.label, 'aria-valuetext': value + '%',
            onChange: function (event) { props.preview(control.field, Number(event.target.value)) },
            onPointerUp: save, onPointerCancel: save, onKeyUp: save, onBlur: save }),
          h('output', { 'aria-live': 'off' }, value + '%')))
    }

    /**
     * A tiny external store, the same shape the app's rows receive from a slot.
     *
     * Kept local rather than supplied through the slot's `store` option because
     * the theme and animation values live in two different places: the theme
     * comes from `ctx.theme`, the animation from this plugin's own settings
     * namespace. One store over both keeps the component a pure projection.
     *
     * @param initial - the first state.
     * @returns the store handle: `getState`, `update`, `subscribe`.
     */
    function createStore(initial) {
      var state = initial
      var listeners = []

      /**
       * Merge a partial state, notifying only when a field actually changed.
       *
       * The merge rule matters more here than it looks. Callers update one field
       * while preserving the rest, so every handler would otherwise allocate a
       * fresh object — and `setState`'s identity check would then see a change on
       * every settings event, re-rendering the section and, with the UI mode as a
       * field, potentially re-running the mode application. Comparing per field
       * keeps "nothing changed" from looking like a change.
       *
       * @param patch - the fields to replace.
       */
      function update(patch) {
        var changed = false
        var next = {}
        for (var key in state) {
          if (!Object.prototype.hasOwnProperty.call(state, key)) continue
          next[key] = Object.prototype.hasOwnProperty.call(patch, key) ? patch[key] : state[key]
          if (next[key] !== state[key]) changed = true
        }
        if (!changed) return
        state = next
        for (var i = 0; i < listeners.length; i += 1) listeners[i]()
      }

      return {
        getState: function () {
          return state
        },
        update: update,
        subscribe: function (listener) {
          listeners.push(listener)
          return function () {
            var at = listeners.indexOf(listener)
            if (at !== -1) listeners.splice(at, 1)
          }
        },
      }
    }

    /**
     * Apply the animation preference to the document.
     *
     * The overlay stylesheet keys off this attribute, so the setting takes effect
     * immediately and covers every element that stylesheet targets.
     *
     * @param preference - `system`, `on`, or `off`.
     */
    function applyAnimation(preference) {
      var root = document.documentElement
      if (preference === 'system' || root.getAttribute(MODE_ATTRIBUTE) === VANILLA) {
        // Absent means "follow the OS", which is what the stylesheet's media
        // query expects. Removing it keeps that single meaning.
        root.removeAttribute('data-dsh-desktop-animation')
        return
      }
      root.setAttribute('data-dsh-desktop-animation', preference)
    }





    /**
     * Write one content font size to the document, the way the app's presenter
     * does.
     *
     * Never throws: a page without a `body` (headless runs, the mode test's DOM
     * stub) or one whose style object is missing is skipped, and a rejecting
     * engine is contained — a font size that fails to apply degrades to the
     * previous size, never to a broken plugin.
     *
     * @param px - the size to write, in px.
     */
    function writeContentFontSize(px) {
      var body = document.body
      if (!body || !body.style || typeof body.style.setProperty !== 'function') return
      try {
        body.style.setProperty(CONTENT_FONT_SIZE_VARIABLE, px + 'px')
      } catch (error) {
        /* A page that refuses the write keeps its current size. */
      }
    }

    /**
     * Apply the UI mode to the document.
     *
     * The attribute is left on `<html>` in BOTH modes rather than being removed
     * for `desktop`. The stylesheet's gate is `html:not([data-dsh-ui='vanilla'])`,
     * so an absent attribute already behaves as `desktop` — but writing it
     * explicitly means the page states which mode it is in, which is what the
     * host half publishes before first paint and what makes the two halves
     * diffable when something looks wrong.
     *
     * @param mode - `desktop` or `vanilla`.
     */
    function applyUiMode(mode) {
      var next = mode === VANILLA ? VANILLA : DESKTOP
      var root = document.documentElement
      if (root.getAttribute(MODE_ATTRIBUTE) !== next) {
        root.setAttribute(MODE_ATTRIBUTE, next)
      }
      return next
    }



    /**
     * Announce an applied mode.
     *
     * Never throws: a listener is third-party code from this plugin's point of
     * view, and a throwing one must not abort the settings write that follows.
     *
     * @param mode - the mode now in effect.
     */
    function announceUiMode(mode) {
      try {
        document.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { mode: mode } }))
      } catch (error) {
        // No logger is reachable from a module-scope helper; the failure is
        // cosmetic (a stale menu label) and the next pass corrects it.
      }
    }

    /**
     * One labelled group of mutually exclusive options.
     *
     * Rendered as real buttons carrying `aria-pressed`, so the state is exposed
     * to assistive technology and the control is keyboard reachable — the same
     * semantics the app's own appearance cubes use.
     *
     * @param props - title, note, options, value, change handler, and `compact`.
     * @returns the group element.
     */
    function OptionGroup(props) {
      var selected = props.value
      var compact = props.compact === true

      var buttons = props.options.map(function (option) {
        var isSelected = option.id === selected
        return h(
          'button',
          {
            key: option.id,
            type: 'button',
            // The overlay's own hook. The button is styled inline here, so the
            // stylesheet cannot key on a CSS-module hash the way it does for the
            // app's components — and inline styles win over a stylesheet rule, so
            // `theme.css` must reach the hover state through a class it owns. This
            // is that class; it is deliberately not an app class name, so the rule
            // in `theme.css` can never collide with a component's own styling.
            className: 'dshAppearance__option',
            'data-color-scheme': props.colorSchemes ? option.id : undefined,
            'aria-pressed': isSelected ? 'true' : 'false',
            onClick: function () {
              props.onChange(option.id)
            },
            style: {
              boxSizing: 'border-box',
              cursor: 'pointer',
              font: 'inherit',
              fontSize: '14px',
              lineHeight: '22px',
              color: 'var(--dsw-alias-label-primary)',
              background: isSelected ? 'var(--dsw-alias-interactive-bg-active)' : 'transparent',
              border: isSelected && props.colorSchemes ? '1px solid var(--dsw-alias-link)' : isSelected
                ? '1px solid var(--dsw-alias-border-l4)'
                : '0.5px solid var(--dsw-alias-border-l4)',
              borderRadius: '12px',
              // Compact rows are shorter than the theme cubes, as requested,
              // while keeping the same width behaviour so the groups align.
              padding: props.colorSchemes ? '8px 18px' : compact ? '8px 20px' : '14px 24px',
              minWidth: '88px',
              flex: '0 0 auto',
            },
          },
          option.swatch ? h('span', { 'aria-hidden': 'true', style: { display: 'inline-block', width: '12px', height: '12px', borderRadius: '50%', background: option.swatch, marginRight: '8px', verticalAlign: 'middle' } }) : null,
          option.label,
        )
      })

      return h(
        'div',
        {
          className: 'dshAppearance__row',
          role: 'group',
          'aria-label': props.title,
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            padding: '16px 0',
          },
        },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
          h(
            'div',
            {
              style: {
                color: 'var(--dsw-alias-label-primary)',
                fontSize: '14px',
                lineHeight: '22px',
              },
            },
            props.title,
          ),
          props.note
            ? h(
                'div',
                {
                  style: {
                    color: 'var(--dsw-alias-label-tertiary)',
                    fontSize: '12px',
                    lineHeight: '18px',
                  },
                },
                props.note,
              )
            : null,
        ),
        h(
          'div',
          { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'stretch', gap: '8px' } },
          buttons,
        ),
        props.control,
        props.error ? h('p', { role: 'alert' }, props.error) : null,
      )
    }

    /**
     * The font-size control: the app's own selector, offering every size the row
     * supports.
     *
     * THE SHAPE IS 通用设置'S OWN SELECTOR, not a form field. The app renders a
     * settings row's value selector as the `Menu` primitive wrapping a pill
     * button — a button with `background: var(--dsw-alias-bg-module-platform)`,
     * `height: 36px`, `border: none`, `border-radius: 18px`, `padding: 0 14px` at
     * `font-size: 14px`/`line-height: 22px` — and that rule appears verbatim in
     * `dsh-client-ui-permission-presets`, `-locale`, `-theme` and `-chat`, so it is
     * the app's shared selector idiom rather than one row's private styling. The
     * popup is the Menu primitive, so what opens here is the same menu every other
     * selector in the window opens — the current value check-marked — rather than
     * the engine's native list, which is what made this control stand apart from
     * 通用设置's.
     *
     * THE ROW ITSELF IS 通用设置'S SETTING-CELL TOO. The app lays a settings row
     * out as one horizontal flex — title and description in a left text column,
     * the value selector on the right, a hairline under the row — and this row
     * now does the same, where it used to stack the selector under the text and
     * read as a form field between rows that keep their control to the right.
     *
     * THE CLOSED CONTROL IS A `<button>`, AND THAT IS WHAT FIXES THE FOCUS RING.
     * This used to be a native `<select>`, and WebView2 matches `:focus-visible`
     * on a `<select>` even for a plain mouse click, so every click drew the thick
     * keyboard ring. A button only matches `:focus-visible` from the keyboard, so
     * a click draws nothing — the behaviour the app's own pill already shows.
     *
     * Styled inline like the option buttons, so `theme.css` reaches its hover
     * state through the `dshAppearance__selector` class for the same reason.
     *
     * THE RANGE STAYS WHOLE. The point of this control is to show all of 10..18 at
     * once — including the three sizes the theme runtime refuses and this plugin
     * applies itself — and a menu of nine items shows them as well as a select
     * ever did, with the current one marked.
     *
     * DEGRADED PATH. Without the primitives module the Menu is unavailable, and the
     * control falls back to the native `<select>` it used to be — same pill, same
     * values, the engine's own popup list.
     *
     * @param props - current size in px and the change handler.
     * @returns the row element.
     */
    function FontSizeRow(props) {
      var value = props.value

      var options = []
      for (var px = FONT_MIN; px <= FONT_MAX; px += 1) options.push(px)

      var openState = React.useState(false)
      var open = openState[0]
      var setOpen = openState[1]
      var triggerRef = React.useRef(null)

      /**
       * Close the menu and put focus back on the pill.
       *
       * The Menu closes itself on an outside pointer-down and on Escape, but it
       * does NOT close on a selection — every one of the app's own selectors
       * closes in its own `onSelect` — and after Escape the item that had focus
       * unmounts with the menu. Refocusing the trigger covers both, and is what
       * keeps a keyboard user on the control they were using.
       */
      var dismiss = function () {
        setOpen(false)
        if (triggerRef.current && typeof triggerRef.current.focus === 'function') triggerRef.current.focus()
      }

      // WEARS 通用设置'S OWN SELECTOR, down to the numbers — see the header
      // comment for where the rule comes from. The chevron is drawn as a
      // background image using the app's own 12x12 path and stroke colour, the
      // same technique `settings-models` uses for its `selectInput`, so the pill
      // reads finished in both paths.
      //
      // THE ROW IS A ROW FLEX NOW, so the pill needs no anti-stretch patch: the
      // app's Setting-Cell is a horizontal flex whose text column carries
      // `flex: 1` and `minWidth: 0`, which is what keeps this control
      // intrinsic-width and right-placed — the `align-self` the old column
      // layout needed is gone with that layout.
      var pillStyle = {
        boxSizing: 'border-box',
        cursor: 'pointer',
        font: 'inherit',
        fontSize: '14px',
        lineHeight: '22px',
        color: 'var(--dsw-alias-label-primary)',
        background: 'var(--dsw-alias-bg-module-platform)',
        border: 'none',
        borderRadius: '18px',
        // The right padding clears the chevron: 14px inset + 12px glyph +
        // 8px of breathing room, matching the app's own `gap: 12px`
        // spacing between a label and its chevron.
        padding: '0 34px 0 14px',
        height: '36px',
        flex: '0 0 auto',
        appearance: 'none',
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12' fill='none'%3E%3Cpath d='M3 4.5L6 7.5L9 4.5' stroke='%2381858C' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")",
        backgroundRepeat: 'no-repeat',
        backgroundPosition: 'right 14px center',
        backgroundSize: '12px 12px',
      }

      var pill = h(
        'button',
        {
          ref: triggerRef,
          type: 'button',
          className: 'dshAppearance__selector',
          'aria-label': t('字号大小'),
          'aria-haspopup': 'menu',
          'aria-expanded': open,
          onClick: function () {
            setOpen(!open)
          },
          onKeyDown: function (event) {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              setOpen(true)
            }
          },
          style: pillStyle,
        },
        value + 'px',
      )

      var control
      if (Menu) {
        control = h(
          'div',
          {
            // The Menu's span is the row's flex child on this path; keeping the
            // wrapper unsizable (`flex: 0 0 auto`) makes the pill's own width
            // the measurement, exactly as the bare pill is on the fallback.
            style: { flex: '0 0 auto' },
          },
          h(Menu, {
            open: open,
            onClose: dismiss,
            // The Menu does not close on selection — the app's own selectors close
            // in their own `onSelect` — so `dismiss` leads here too.
            onSelect: function (id) {
              dismiss()
              props.onChange(Number(id))
            },
            // 通用设置's selector passes the current id and nothing else: the
            // Menu's default `selection: 'check'` marks it, `align: 'start'` drops
            // the panel from the pill's left edge, and `portal: true` renders it
            // as the same surface every other dropdown uses.
            items: options.map(function (px) {
              return { id: String(px), label: px + 'px' }
            }),
            selectedId: String(value),
            portal: true,
            align: 'start',
            anchor: pill,
          }),
        )
      } else {
        control = h(
          'select',
          {
            'aria-label': t('字号大小'),
            className: 'dshAppearance__selector',
            value: String(value),
            onChange: function (event) {
              props.onChange(Number(event.target.value))
            },
            style: pillStyle,
          },
          options.map(function (px) {
            return h('option', { key: px, value: String(px) }, px + 'px')
          }),
        )
      }

      return h(
        'div',
        {
          style: {
            // THE APP'S SETTING-CELL, not a stacked field: title and note in a
            // left text column, the selector on the right of the same line, a
            // hairline under the row — the layout every 通用设置 row wears.
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '16px 0',
            borderBottom: '0.5px solid var(--dsw-alias-border-l2)',
          },
        },
        h(
          'div',
          {
            // `flex: 1` hands the row's remaining width to the text and
            // `minWidth: 0` lets a long note wrap instead of shoving the pill;
            // without the pair the selector would drift to the text rather
            // than the row's right edge.
            style: { display: 'flex', flex: 1, flexDirection: 'column', gap: '2px', minWidth: 0 },
          },
          h(
            'div',
            {
              style: {
                color: 'var(--dsw-alias-label-primary)',
                fontSize: '14px',
                lineHeight: '22px',
              },
            },
            t('字号大小'),
          ),
          h(
            'div',
            {
              style: {
                color: 'var(--dsw-alias-label-tertiary)',
                fontSize: '12px',
                lineHeight: '18px',
              },
            },
            t('仅影响会话内容的字号'),
          ),
        ),
        control,
      )
    }

    /**
     * Build the section component bound to its dependencies.
     *
     * @param deps - the theme owner, the store, and the theme/animation/font-size
     *   setters the option rows call.
     * @returns a component taking only slot props.
     */
    var BACKGROUND_REGIONS = [['Navigation', t('标题栏与左边导航栏')], ['Right', t('侧边栏区域')], ['Chat', t('中间会话区域')]]
    var BACKGROUND_TARGETS = { Navigation: ['titlebar', 'left'], Right: ['right'], Chat: ['chat'] }
    function backgroundSettings(section) {
      var result = { backgroundImage: '', backgroundTransparency: 40, backgroundBlur: 0 }
      var surfaceDefaults = { Right: 15, Chat: 40 }
      BACKGROUND_REGIONS.forEach(function (region) {
        result['background' + region[0]] = true
        if (region[0] === 'Navigation') return
        var previous = section && section['background' + region[0] + 'Transparency']
        result['background' + region[0] + 'SurfaceTransparency'] = typeof previous === 'number' ? 100 - previous : surfaceDefaults[region[0]]
      })
      // Missing legacy switches were enabled. Keep the merged region enabled
      // whenever either old region was enabled; the shared field takes priority.
      result.backgroundNavigation = !section || section.backgroundTitlebar !== false || section.backgroundLeft !== false
      // Prefer the sidebar's saved tint when migrating separate controls. Only
      // fall back to the title bar when the sidebar has no saved preference.
      result.backgroundNavigationSurfaceTransparency = 50
      if (section) {
        for (var region of ['Left', 'Titlebar']) {
          var surface = section['background' + region + 'SurfaceTransparency']
          var legacy = section['background' + region + 'Transparency']
          if (typeof surface === 'number' || typeof legacy === 'number') {
            result.backgroundNavigationSurfaceTransparency = typeof surface === 'number' ? surface : 100 - legacy
            break
          }
        }
      }
      Object.keys(result).forEach(function (key) {
        if (section && typeof section[key] === typeof result[key]) result[key] = section[key]
      })
      return result
    }

    /** Bound decoded display surfaces. Attachment bytes remain owned by DSH. */
    async function imageDisplayBlob(blob, maxEdge, maxPixels) {
      var bitmap, image, source, canvas
      try {
        if (typeof createImageBitmap === 'function') bitmap = await createImageBitmap(blob)
        else {
          source = URL.createObjectURL(blob)
          image = new Image()
          image.src = source
          await image.decode()
        }
        var width = bitmap ? bitmap.width : image.naturalWidth
        var height = bitmap ? bitmap.height : image.naturalHeight
        var scale = Math.min(1, maxEdge / width, maxEdge / height, Math.sqrt(maxPixels / (width * height)))
        if (!(scale < 1)) return blob
        // Preserve animation rather than silently replacing it with frame one.
        if (blob.type === 'image/gif') return blob
        if (blob.type === 'image/png' || blob.type === 'image/webp') {
          var header = new DataView(await blob.slice(0, 65536).arrayBuffer())
          var offset = blob.type === 'image/png' ? 8 : 12
          while (offset + 8 <= header.byteLength) {
            var type = header.getUint32(offset + (blob.type === 'image/png' ? 4 : 0))
            if (type === 0x6163544c || type === 0x414e494d) return blob // acTL / ANIM
            if (blob.type === 'image/png' && type === 0x49444154) break // IDAT: acTL must precede image data
            if (blob.type === 'image/webp' && type === 0x56503858 && offset + 9 <= header.byteLength
              && (header.getUint8(offset + 8) & 2)) return blob // VP8X animation flag
            var length = header.getUint32(offset + (blob.type === 'image/png' ? 0 : 4), blob.type === 'image/webp')
            offset += blob.type === 'image/png' ? length + 12 : length + 8 + (length % 2)
          }
          // Unusually large metadata can put animation headers past this probe.
          // Preserve those bytes rather than flattening an unknown format.
          if (offset + 8 > header.byteLength && offset + 8 <= blob.size) return blob
        }
        canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(width * scale))
        canvas.height = Math.max(1, Math.round(height * scale))
        var context = canvas.getContext('2d')
        if (!context) throw new Error(t('图片无法解码，请选择其他图片'))
        context.drawImage(bitmap || image, 0, 0, canvas.width, canvas.height)
        return await new Promise(function (resolve, reject) {
          canvas.toBlob(function (result) { result ? resolve(result) : reject(new Error(t('无法读取图片，请重新选择'))) }, 'image/webp', 0.88)
        })
      } finally {
        bitmap?.close()
        if (image) image.src = ''
        if (source) URL.revokeObjectURL(source)
        if (canvas) { canvas.width = 1; canvas.height = 1 }
      }
    }

    function imageDataBlob(source) {
      var comma = source.indexOf(','), binary = atob(source.slice(comma + 1))
      var bytes = Uint8Array.from(binary, function (char) { return char.charCodeAt(0) })
      return new Blob([bytes], { type: source.slice(5, comma).split(';')[0] })
    }

    function imageDataURL(blob) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader()
        reader.onload = function () { resolve(reader.result) }
        reader.onerror = function () { reject(new Error(t('无法读取图片，请重新选择'))) }
        reader.readAsDataURL(blob)
      })
    }

    /** Replace only the DOM thumbnail. Native click handlers still own the
     * original URL; copy/save explicitly resolve the original marker too. */
    function bindImagePreviews() {
      if (!document.body || !window.IntersectionObserver || !window.MutationObserver) return function () {}
      var selector = '[class*="_imageItem"] > button > img, [data-composer-card] button[class*="_thumbnail"] > img, button[data-variant="single"] > img, button[data-variant="tile"] > img, button[data-variant="thumbnail"] > img'
      var entries = new Map(), pending = new Set(), active = 0, disposed = false
      function forget(image, entry, restore) {
        entry.controller.abort()
        pending.delete(image)
        visibility.unobserve(image)
        entries.delete(image)
        if (restore && entry.url && image.src === entry.url) image.src = entry.source
        image.removeAttribute('data-dsh-image-original')
        if (entry.url) URL.revokeObjectURL(entry.url)
      }
      function pump() {
        if (disposed || active >= 2) return
        var image = pending.values().next().value
        if (!image) return
        pending.delete(image)
        var entry = entries.get(image)
        if (!entry || !image.isConnected) { pump(); return }
        active++
        ;(async function () {
          try {
            var response = await fetch(entry.source, { signal: entry.controller.signal })
            if (!response.ok) return
            var blob = await response.blob()
            if (!/^image\/(png|jpeg|webp|bmp)$/.test(blob.type)) return
            var display = await imageDisplayBlob(blob, 480, 480 * 480)
            if (display === blob || disposed || entry.controller.signal.aborted || entries.get(image) !== entry || !image.isConnected || image.src !== entry.source) return
            entry.url = URL.createObjectURL(display)
            image.setAttribute('data-dsh-image-original', entry.source)
            image.src = entry.url
          } catch (_) {
            // A failed/retired preview leaves the native image and retry intact.
          } finally { active--; pump() }
        })()
        pump()
      }
      function track(image) {
        if (!image.matches(selector) || image.closest('[role="dialog"], [data-dsh-ghost]')) return
        var entry = entries.get(image)
        if (entry && (image.src === entry.url || image.src === entry.source)) return
        if (entry) forget(image, entry, false)
        if (!image.src || (image.naturalWidth && image.naturalWidth <= 480 && image.naturalHeight <= 480)) return
        image.loading = 'lazy'
        image.decoding = 'async'
        entries.set(image, { source: image.src, url: '', controller: new AbortController(), requested: false })
        visibility.observe(image)
      }
      var visibility = new IntersectionObserver(function (records) {
        records.forEach(function (record) {
          var entry = entries.get(record.target)
          if (entry && record.isIntersecting && !entry.requested) {
            entry.requested = true
            pending.add(record.target)
          }
        })
        pump()
      }, { rootMargin: '400px 0px' })
      function added(node) {
        if (node.nodeType !== 1) return
        if (node.tagName === 'IMG') track(node)
        node.querySelectorAll(selector).forEach(track)
      }
      var observer = new MutationObserver(function (records) {
        var removed = false
        records.forEach(function (record) {
          if (record.type === 'attributes') track(record.target)
          else { record.addedNodes.forEach(added); removed ||= record.removedNodes.length > 0 }
        })
        if (removed) entries.forEach(function (entry, image) { if (!image.isConnected) forget(image, entry, true) })
      })
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] })
      document.querySelectorAll(selector).forEach(track)
      return function () {
        disposed = true
        observer.disconnect(); visibility.disconnect()
        entries.forEach(function (entry, image) { forget(image, entry, true) })
        pending.clear()
      }
    }

    function BackgroundSettings(props) {
      useLocale(React)
      var state = props.state
      var input = React.useRef(null)
      var selection = React.useRef(0)
      var busyState = React.useState(false), busy = busyState[0], setBusy = busyState[1]
      function slider(label, field, disabled) {
        return h('label', { className: 'dshAppearance__backgroundSlider' },
          h('span', null, label),
          h(SettingsRange, { type: 'range', min: 0, max: 100, step: 1, value: state[field], disabled: disabled,
            'aria-label': label, 'aria-valuetext': state[field] + '%',
            onChange: function (event) { props.preview(field, Number(event.target.value)) },
            onPointerUp: function (event) { props.save(field, Number(event.target.value)) },
            onPointerCancel: function (event) { props.save(field, Number(event.target.value)) },
            onKeyUp: function (event) { props.save(field, Number(event.target.value)) },
            onBlur: function (event) { props.save(field, Number(event.target.value)) } }),
          h('output', null, state[field] + '%'))
      }
      async function choose(event) {
        var file = event.target.files && event.target.files[0]
        event.target.value = ''
        if (!file) return
        var token = ++selection.current
        setBusy(true)
        props.error('')
        try {
          if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) throw new Error(t('请选择 PNG、JPG、WebP 或 GIF 图片'))
          if (file.size > 5 * 1024 * 1024) throw new Error(t('图片不能超过 5 MB，请压缩后重试'))
          var display = await imageDisplayBlob(file, 2560, 4 * 1024 * 1024)
          if (token !== selection.current) return
          var data = await imageDataURL(display)
          if (token === selection.current) props.save('backgroundImage', data)
        } catch (error) { if (token === selection.current) props.error(error.message) }
        finally { if (token === selection.current) setBusy(false) }
      }
      return h('div', { className: 'dshAppearance__background' },
        h('input', { ref: input, type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true, onChange: choose }),
        h('div', { className: 'dshAppearance__backgroundActions' },
          h('button', { type: 'button', disabled: busy, onClick: function () { input.current.click() } }, busy ? t('正在读取…') : state.backgroundImage ? t('更换图片') : t('选择图片')),
          h('button', { type: 'button', disabled: !state.backgroundImage && !busy, onClick: function () { selection.current++; setBusy(false); props.save('backgroundImage', '') } }, t('移除图片')),
          h('span', null, t('PNG / JPG / WebP / GIF，最大 5 MB'))),
        state.backgroundPreview ? h('img', { className: 'dshAppearance__backgroundPreview', src: state.backgroundPreview, decoding: 'async', loading: 'lazy', alt: t('当前背景图片预览') }) : null,
        state.backgroundError ? h('p', { role: 'alert' }, state.backgroundError) : null,
        slider(t('图片总透明度'), 'backgroundTransparency', !state.backgroundImage),
        slider(t('图片模糊程度'), 'backgroundBlur', !state.backgroundImage),
        BACKGROUND_REGIONS.map(function (region) {
          var field = 'background' + region[0]
          var navigation = region[0] === 'Navigation'
          return h('div', { key: field, className: 'dshAppearance__backgroundRegion' },
            h('label', null, h('input', { type: 'checkbox', checked: state[field], disabled: !state.backgroundImage,
              onChange: function (event) { props.save(field, event.target.checked) } }), t('在{region}显示', { region: t(region[1]) })),
            slider(
              navigation ? t('标题栏与左边导航栏底色透明度') : t('{region}底色透明度', { region: t(region[1]) }),
              navigation ? 'backgroundNavigationSurfaceTransparency' : field + 'SurfaceTransparency',
              !state.backgroundImage || !state[field]),
            region[0] === 'Chat' ? h('p', null, t('同时应用于代码评审、自动化任务和插件页面（含插件市场）。')) : null)
        }))
    }

    function createSection(deps) {
      // DSH binds a single store per row. Reuse the components with the live
      // theme snapshot so a second injection cannot displace General's store.
      const slot = 'settings.general.item'
      const subscribe = listener => deps.slots.subscribe?.(slot, listener) ?? (() => {})
      function useThemeRow(id) {
        const read = () => deps.slots.entriesOfSlot?.(slot).find(entry =>
          entry.options.id === id && entry.locale === 'settings.theme')?.component
        return React.useSyncExternalStore(subscribe, read, read)
      }

      return function AppearanceSection(props = {}) {
        useLocale(React)
        // The store is the single source the component projects. `useSyncExternalStore`
        // is the supported way to read an external store without tearing, and it
        // is what the app's own rows use through their slot store.
        var state = React.useSyncExternalStore(
          deps.store.subscribe,
          deps.store.getState,
          deps.store.getState,
        )
        const AppearanceRow = useThemeRow('appearance')
        const FontSettingsGroup = useThemeRow('font-size')
        const snapshot = state.theme
        const size = state.fontSizeOverride ?? readThemeFontSize(snapshot)
        const useTheme = select => select(snapshot)
        const useFonts = select => select({
          fontSizes: { ...snapshot.fontSizes, text: size },
          fontFamilies: snapshot.fontFamilies,
        })

        function card(title, ...rows) {
          return h('section', { 'aria-label': title },
            h('h2', null, title),
            h('div', { className: 'dshAppearance__card' }, ...rows))
        }

        const appearance = card(t('外观'),
          AppearanceRow && props.t && snapshot
            ? h('div', { className: 'dshAppearance__theme', role: 'group', 'aria-label': t('主题') },
                h(AppearanceRow, { t: props.t, useStore: useTheme, setTheme: deps.setTheme }))
            : h(OptionGroup, {
                title: t('主题'),
                note: window.__DSH_REMOTE_THEME__
                  ? t('主题选择仅保存在当前浏览器；跟随系统会随当前设备的外观自动切换')
                  : t('选择界面配色；跟随系统会随 Windows 外观自动切换'),
                options: THEME_OPTIONS,
                value: snapshot?.preference ?? 'system',
                onChange: deps.setTheme,
              }),
          FontSettingsGroup && props.t && snapshot?.fontSizes && snapshot.fontFamilies
            ? h(FontSettingsGroup, {
                t: props.t,
                useStore: useFonts,
                setFontFamily: deps.setFontFamily,
                setFontSize: deps.setRoleFontSize,
              })
            : h(FontSizeRow, { value: size, onChange: deps.setFontSize }),
          h(OptionGroup, {
            title: t('配色方案'),
            options: COLOR_SCHEME_OPTIONS,
            value: state.colorScheme,
            onChange: deps.setColorScheme,
            error: state.colorSchemeError,
            compact: true,
            colorSchemes: true,
          }),
          h(OptionGroup, {
            title: t('动画'),
            note: t('控制界面过渡与悬停效果；关闭后所有动画停止'),
            options: ANIMATION_OPTIONS,
            value: state.animation,
            onChange: deps.setAnimation,
            compact: true,
          }),
          h(OptionGroup, {
            title: t('推理等级控件'),
            options: REASONING_CONTROL_OPTIONS, value: state.reasoningControl, onChange: deps.setReasoningControl, compact: true,
            error: state.reasoningControlError,
          }),
        )
        const effects = card(t('界面效果'),
          h(OptionGroup, {
            title: t('输入框/面板效果'),
            options: COMPOSER_MATERIAL_OPTIONS,
            value: state.composerMaterial,
            onChange: deps.setComposerMaterial,
            error: state.composerMaterialError,
            compact: true,
            control: h(ComposerMaterialSlider, { key: state.composerMaterial, state: state,
              preview: deps.previewComposerSetting, save: deps.saveComposerSetting }),
          }),
          h(OptionGroup, {
            title: t('Dialog 效果'),
            options: COMPOSER_MATERIAL_OPTIONS,
            value: state.dialogMaterial,
            onChange: deps.setDialogMaterial,
            error: state.dialogMaterialError,
            compact: true,
            control: h(ComposerMaterialSlider, { key: state.dialogMaterial, state: state, surface: MATERIAL_SURFACES[1],
              preview: deps.previewComposerSetting, save: deps.saveComposerSetting }),
          }),
          h(OptionGroup, {
            title: t('弹出层效果'),
            options: COMPOSER_MATERIAL_OPTIONS,
            value: state.popupMaterial,
            onChange: deps.setPopupMaterial,
            error: state.popupMaterialError,
            compact: true,
            control: h(ComposerMaterialSlider, { key: state.popupMaterial, state: state, surface: MATERIAL_SURFACES[2],
              preview: deps.previewComposerSetting, save: deps.saveComposerSetting }),
          }),
        )
        const background = card(t('背景图片'),
          h(BackgroundSettings, { state: state, preview: deps.previewBackground, save: deps.saveBackground, error: deps.backgroundError }),
        )
        return h('div', { className: 'dshAppearance' }, appearance, effects, background)
      }
    }

    /**
     * Register the section and wire the animation preference.
     *
     * @param ctx - the client root context.
     */
    // Retire distant, settled bodies instead of retaining their syntax trees and
    // DOM. Anchors and plain searchable text stay resident; streaming, selected,
    // focused and explicitly interacted-with bodies keep their native state.
    function bindTranscriptViewport(ctx) {
      if (!window.IntersectionObserver || !window.ResizeObserver || !('onbeforematch' in document.documentElement)
        || typeof ctx.slots.entries !== 'function') return
      var slot = 'conversation.chat.node'
      // Keep only geometry across session switches, never React trees or message
      // payloads. Measurements are hints until the body is visible again.
      var measurements = new Map()
      function remember(state) {
        if (!state.cacheKey || !state.measured) return
        measurements.delete(state.cacheKey)
        measurements.set(state.cacheKey, { height: state.height, width: state.width })
        if (measurements.size > 2048) measurements.delete(measurements.keys().next().value)
      }
      function preview(data, part) {
        if (!Array.isArray(data?.blocks)) return null
        var text = [], height = 0
        for (var block of data.blocks) {
          if (part === 'reasoning' && block.kind !== 'reasoning' || part === 'response' && block.kind === 'reasoning') continue
          if (block.kind === 'text' || block.kind === 'reasoning') {
            if (typeof block.text !== 'string') return null
            text.push(block.text)
            height += block.kind === 'reasoning' ? 32
              : 24 * Math.max(1, Math.ceil(block.text.length / 80) + (block.text.match(/\n/g)?.length || 0)) + 16
          } else if (block.kind === 'image') {
            text.push(block.attachment?.name || '')
            height += 240
          } else if (block.kind !== 'tool-call') return null
        }
        return text.length ? { text: text.join('\n'), height: Math.max(24, height) } : null
      }
      ctx.slots.inject(slot, function () {
        var states = new Map(), mounted = new Map(), wrappers = new Set(), syncing = false, searching = false
        var flush = function (fn) { fn() }
        try { flush = require('react-dom').flushSync || flush } catch (_) {}
        function reveal(state) {
          if (!state.resident) { state.resident = true; state.measured = false; state.render(true) }
        }
        function reconcile(node, state) {
          if (!node.isConnected) return
          // Selection access can flush layout in Chromium. Never query it once
          // per body during a React commit; selectionchange updates this flag.
          if (state.visible || searching || state.selected || state.pinned || !state.evictable || node.contains(document.activeElement)) {
            reveal(state); return
          }
          if (state.resident && state.measured && state.height > 0) {
            state.text = node.textContent
            remember(state)
            state.resident = false
            state.render(false)
          }
        }
        var sizes = new ResizeObserver(function (entries) {
          entries.forEach(function (entry) {
            var state = states.get(entry.target)
            if (!state) return
            // Resizing a window must not rehydrate every offscreen message.
            // The observer measures its new width when it next becomes visible.
            if (!state.resident) return
            state.width = entry.contentRect.width
            if (entry.contentRect.height > 0) {
              state.height = entry.contentRect.height
              state.measured = true
              remember(state)
            }
            reconcile(entry.target, state)
          })
        })
        var visibility = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            var state = states.get(entry.target)
            if (!state) return
            state.visible = entry.isIntersecting
            reconcile(entry.target, state)
          })
        }, { rootMargin: '800px 0px' })
        function search(on) {
          searching = on
          flush(function () { states.forEach(function (state, node) { reconcile(node, state) }) })
        }
        function keydown(event) {
          if (event.key === 'F3' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f')) search(true)
          // Native select-all/copy must include rich historical content too.
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a'
            && !event.target.closest?.('input, textarea, [contenteditable="true"]')) search(true)
          if (event.key === 'Escape') search(false)
        }
        function resume(event) {
          if (!event.target.closest?.('[data-dsh-chat-viewport]')) search(false)
        }
        function selectionChanged() {
          var selection = window.getSelection()
          var range = selection && !selection.isCollapsed && selection.rangeCount ? selection.getRangeAt(0) : null
          var restore = range?.cloneRange(), changed = false
          flush(function () {
            states.forEach(function (state, node) {
              state.selected = !!range && range.intersectsNode(node)
              if (!state.resident && state.selected) { changed = true; reveal(state) }
              else reconcile(node, state)
            })
          })
          if (changed) { selection.removeAllRanges(); selection.addRange(restore) }
        }
        function attach(node, state) {
          states.set(node, state)
          function found() { search(true) }
          // User-controlled disclosures/editors must not lose their local state.
          function pin() { state.pinned = true }
          node.addEventListener('beforematch', found, true)
          node.addEventListener('pointerdown', pin, true)
          node.addEventListener('keydown', pin, true)
          sizes.observe(node); visibility.observe(node)
          return function () {
            sizes.unobserve(node); visibility.unobserve(node); states.delete(node)
            node.removeEventListener('beforematch', found, true)
            node.removeEventListener('pointerdown', pin, true)
            node.removeEventListener('keydown', pin, true)
          }
        }
        function sync() {
          if (syncing) return
          syncing = true
          try {
            var entries = ctx.slots.entries(slot).filter(function (entry) {
              return !wrappers.has(entry.component) && ['assistant-step', 'unknown'].includes(entry.options.key)
            }).slice().sort(function (a, b) { return (a.options.priority || 0) - (b.options.priority || 0) })
            var chosen = new Map()
            entries.forEach(function (entry) { if (!chosen.has(entry.options.key)) chosen.set(entry.options.key, entry) })
            mounted.forEach(function (value, key) { if (chosen.get(key) !== value.entry) { value.remove(); mounted.delete(key) } })
            chosen.forEach(function (entry, key) {
              if (mounted.has(key)) return
              var delegate = window.__DSH_SLOT_CHILDREN__?.(React, ctx.slots, entry, 'desktop.viewport.' + key)
              function ViewportBody(props) {
                var root = React.useRef(null)
                var data = props.node?.data
                var settled = props.node?.kind === 'assistant-step' && data?.status !== 'running'
                  && (!!data?.finalNode || ['completed', 'complete', 'done', 'interrupted', 'stopped', 'failed'].includes(data?.status))
                var summary = React.useMemo(function () { return settled ? preview(data, props.groupPart) : null }, [data?.blocks, props.groupPart, settled])
                var rendered = React.useState(function () { return !summary || searching }), resident = rendered[0]
                var state = React.useRef(null)
                var cacheKey = props.sessionId == null || (props.node?.key ?? props.node?.id) == null ? null
                  : JSON.stringify([props.sessionId, props.node.key ?? props.node.id, props.groupPart, !!props.turnProcess?.open])
                if (!state.current) {
                  var cached = measurements.get(cacheKey)
                  state.current = { visible: false, height: cached?.height || summary?.height || 0, width: cached?.width || 0,
                    resident: resident, measured: false, text: summary?.text || '', pinned: false, render: rendered[1], cacheKey: cacheKey }
                }
                state.current.cacheKey = cacheKey
                if (state.current.summary !== summary) {
                  state.current.summary = summary
                  if (summary) state.current.text = summary.text
                }
                // Unknown third-party block formats retain their native renderer.
                state.current.evictable = settled && !!summary
                React.useLayoutEffect(function () { return attach(root.current, state.current) }, [])
                React.useLayoutEffect(function () {
                  if (!summary) reveal(state.current)
                  if (resident) {
                    // Re-observe even if the restored body exactly matches its
                    // placeholder: ResizeObserver otherwise emits no new size.
                    state.current.measured = false
                    sizes.unobserve(root.current); sizes.observe(root.current)
                  }
                  reconcile(root.current, state.current)
                }, [summary, settled, resident])
                return React.createElement('div', { ref: root, 'data-dsh-chat-viewport': resident ? 'resident' : 'placeholder',
                  style: { display: 'flow-root',
                    minHeight: resident ? undefined : state.current.height + 'px' } },
                  resident ? React.createElement(delegate ? delegate.component : entry.component, props)
                    : React.createElement('div', { hidden: 'until-found', style: { whiteSpace: 'pre-wrap' } }, state.current.text))
              }
              ViewportBody.__dshTranscriptViewport = true
              wrappers.add(ViewportBody)
              var unregister = ctx.slots.register(Object.assign({}, entry.options, {
                name: slot, priority: (entry.options.priority || 0) - 10,
                inject: entry.inject, store: entry.store, locale: entry.locale, select: entry.select, children: delegate?.children,
              }), ViewportBody)
              var unmount
              try { unmount = delegate?.mount() } catch (error) { unregister(); throw error }
              mounted.set(key, { entry: entry, remove: function () { unmount?.(); unregister() } })
            })
          } finally { syncing = false }
        }
        var off = ctx.slots.subscribe(slot, sync)
        document.addEventListener('keydown', keydown, true)
        document.addEventListener('pointerdown', resume, true)
        document.addEventListener('selectionchange', selectionChanged)
        sync()
        return function () {
          off(); sizes.disconnect(); visibility.disconnect()
          document.removeEventListener('keydown', keydown, true)
          document.removeEventListener('pointerdown', resume, true)
          document.removeEventListener('selectionchange', selectionChanged)
          states.clear()
          mounted.forEach(function (value) { value.remove() }); mounted.clear(); wrappers.clear()
        }
      })
    }

    /** Keep all conversation views directly in the desktop tab strip. */
    function bindConversationTabs(ctx) {
      if (typeof ctx.slots.entries !== 'function' || typeof ctx.slots.subscribe !== 'function') return
      var slot = 'conversation.session.header'
      var actionsSlot = slot + '.views.actions'
      ctx.slots.inject(slot, function () {
        var entry, restore
        var enabled = true
        var noUnpinnedTabs = []
        function desktopSource(source, value) {
          return {
            getSnapshot: () => enabled && document.documentElement.getAttribute(MODE_ATTRIBUTE) !== VANILLA
              ? value : source.getSnapshot(),
            subscribe: function (listener) {
              var unsubscribe = source.subscribe(listener)
              document.addEventListener(CHANGE_EVENT, listener)
              return function () { document.removeEventListener(CHANGE_EVENT, listener); unsubscribe() }
            },
          }
        }
        function sync() {
          var next = ctx.slots.entries(slot).find(function (candidate) {
            return candidate.children?.[actionsSlot] && typeof candidate.inject === 'function'
          })
          if (next === entry) return
          restore?.()
          entry = next
          restore = undefined
          if (!next || !Object.getOwnPropertyDescriptor(next, 'inject')?.writable) return
          // Keep the native header and its child slots. Disabling view actions
          // makes the native header render all pinned views directly as tabs.
          var inject = next.inject
          function injectTabs(...args) {
            var props = inject(...args)
            if (!props.hooks?.entryActions || !props.hooks?.entryPins) return props
            return Object.assign({}, props, { hooks: Object.assign({}, props.hooks, {
              entryActions: desktopSource(props.hooks.entryActions, false),
              entryPins: desktopSource(props.hooks.entryPins, noUnpinnedTabs),
            }) })
          }
          next.inject = injectTabs
          restore = function () { if (next.inject === injectTabs) next.inject = inject }
        }
        var unsubscribe = ctx.slots.subscribe(slot, sync)
        sync()
        return function () {
          unsubscribe()
          restore?.()
          enabled = false
          announceUiMode(document.documentElement.getAttribute(MODE_ATTRIBUTE))
        }
      })
    }

    // Let navigation paint before React builds the transcript. The native factory
    // still owns the composer, scroll restoration and all session-specific slots.
    function ConversationBody({ sessionId, useSession, useSessions, children }) {
      const blank = useSessions(list => list.byId[sessionId]?.blank)
      const status = useSession(session => session?.removed ? 'removed' : session?.openState)
      const opening = status === 'cold' || status === 'loading'
      const [view, setView] = React.useState({ sessionId: undefined, pending: false })
      if (view.sessionId !== sessionId) {
        // Preserve the editor when a blank workspace adopts its first session.
        // Snapshot restoration needs the native scrollport on its first frame.
        const pending = sessionId != null && blank !== true && (opening || status === 'open') &&
          !window.__DSH_UI_STATE__?.isConnectionSuspended?.()
        setView({ sessionId, pending })
      }
      const painted = React.useRef(null)
      React.useLayoutEffect(() => {
        if (!view.pending) return
        function reveal() {
          // A newer selection, including a rapid A → B → A, supersedes this work.
          React.startTransition(() => setView(current => current === view ? { ...view, pending: false } : current))
        }
        // Overlap the first paint with the history request. Cached sessions
        // must yield a frame too, but slow ones can render as soon as they open.
        if (painted.current === view) {
          if (!opening) reveal()
          return
        }
        let frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => {
            painted.current = view
            if (!opening) reveal()
          })
        })
        return () => cancelAnimationFrame(frame)
      }, [view, opening])
      if (!view.pending || (!opening && status !== 'open')) return children
      return h('div', { className: 'dshSessionLoading', role: 'status', 'data-dsh-session-loading': sessionId,
        'data-conversation-region': 'chat' }, t('正在加载会话…'))
    }

    /** Keep the split conversation header resident while its session slots rebind. */
    function bindResidentConversationHeader(ctx) {
      const host = ctx.slots.hostFace?.()
      if (!host?.factoryOf || !host.scope) return
      const native = { ...host }
      const sessionHeader = 'conversation.session.header'
      const components = {
        'main.conversation': 'ConversationRoot',
        'conversation.header': 'ConversationHeader',
        [sessionHeader]: 'ConversationSessionHeader',
      }
      const names = Object.keys(components)
      const residentSpecs = new WeakMap(), residentEntries = new WeakMap(), originalEntries = new WeakMap()
      const hooks = new WeakMap()
      const absent = { subscribe: () => () => {}, getSnapshot: () => undefined }
      const identity = value => value

      function hook(source = absent) {
        if (!hooks.has(source)) {
          const subscribe = listener => source.subscribe(listener)
          const snapshot = () => source.getSnapshot()
          hooks.set(source, (select = identity) => React.useSyncExternalStore(subscribe, () => select(snapshot())))
        }
        return hooks.get(source)
      }

      function resident(name) {
        if (!names.includes(name) || document.documentElement.getAttribute(MODE_ATTRIBUTE) === VANILLA) return false
        // The earlier monolithic layout does not have a separately scoped body.
        return native.factoryOf('conversation.content')?.scope === 'session-maybe' && names.every(slot => {
          const entry = native.entriesOfSlot(slot)[0]
          const strict = slot === sessionHeader
          return native.specOf(slot)?.scope === (strict ? 'session' : 'session-maybe') &&
            entry?.component.name === components[slot] && (strict ? entry.store && entry.inject : !entry.store && !entry.inject)
        })
      }

      function residentEntry(entry) {
        if (residentEntries.has(entry)) return residentEntries.get(entry)
        const Component = entry.component
        function ConversationHeaderWhileLoading(props) {
          const hasHistory = props.useSessions(list => list.byId[props.sessionId]?.blank === false)
          function useHeaderSession(select) {
            const session = props.useSession(identity)
            // The live binding starts blank until history arrives. Opening an
            // existing conversation should keep the view row in place.
            return select(hasHistory && session?.blank ? { ...session, blank: false } : session)
          }
          return h(Component, { ...props, useSession: useHeaderSession })
        }
        function ConversationShell(props) {
          function renderFactorySlot(name, input, options) {
            const body = props.renderFactorySlot(name, input, options)
            if (name !== 'conversation.content' || input.variant !== 'main') return body
            return h(ConversationBody, { sessionId: props.sessionId, useSession: props.useSession,
              useSessions: props.useSessions }, body)
          }
          return h(Component, { ...props, renderFactorySlot })
        }
        const Header = entry.children?.[sessionHeader] ? ConversationHeaderWhileLoading
          : entry.children?.['conversation.header'] && !document.documentElement.hasAttribute('data-dsh-browser')
            ? ConversationShell : Component
        const wrapped = { ...entry, store: undefined, inject: undefined, component: function ResidentHeaderEntry(props) {
          hook(native.scopeRevision)()
          const binding = hook(native.scope('session')?.current)()
          const scoped = React.useMemo(() => {
            if (!binding) return {}
            const { key, hooks: sources } = binding
            const sourceProps = { sessionId: key, useSession: hook(sources.session), useConversation: hook(sources.conversation) }
            if (!entry.store || key === undefined) return sourceProps
            const store = native.storeOf(entry, binding)
            const { hooks: injectedSources, ...injected } = entry.inject(key, store.actions)
            // Rebind every observable declared by the native header. Newer DSH
            // adds its view pin and action sources beside the view list.
            const injectedHooks = Object.fromEntries(Object.entries(injectedSources || {}).map(([name, source]) =>
              ['use' + name[0].toUpperCase() + name.slice(1), hook(source)]))
            return { ...sourceProps, useStore: hook(store), actions: store.actions, ...injected, ...injectedHooks }
          }, [binding])
          if (entry.store && binding?.key === undefined) return null
          return h(Header, { ...props, ...scoped })
        } }
        residentEntries.set(entry, wrapped)
        originalEntries.set(wrapped, entry)
        return wrapped
      }

      ctx.effect(function () {
        const overrides = {
          specOf(name) {
            const spec = native.specOf(name)
            if (!resident(name)) return spec
            if (!residentSpecs.has(spec)) residentSpecs.set(spec, { ...spec, scope: 'root' })
            return residentSpecs.get(spec)
          },
          entriesOfSlot(name) {
            const entries = native.entriesOfSlot(name)
            return resident(name) ? [residentEntry(entries[0]), ...entries.slice(1)] : entries
          },
          isLive: entry => native.isLive(originalEntries.get(entry) || entry),
          reportEntryError: (name, entry, ...args) => native.reportEntryError(name, originalEntries.get(entry) || entry, ...args),
          subscribe(name, listener) {
            const unsubscribe = native.subscribe(name, listener)
            if (!names.includes(name)) return unsubscribe
            document.addEventListener(CHANGE_EVENT, listener)
            return () => { document.removeEventListener(CHANGE_EVENT, listener); unsubscribe() }
          },
          getVersion: name => names.includes(name) ? native.getVersion(name) * 2 + Number(resident(name)) : native.getVersion(name),
        }
        Object.assign(host, overrides)
        return () => {
          for (const name of Object.keys(overrides)) if (host[name] === overrides[name]) host[name] = native[name]
          announceUiMode(document.documentElement.getAttribute(MODE_ATTRIBUTE))
        }
      })
    }

    function tabCloseItems({ one = true, others, all = true }) {
      return [
        { id: 'one', label: t('关闭该标签'), disabled: !one },
        { id: 'others', label: t('关闭其他标签'), disabled: !others },
        { id: 'all', label: t('关闭所有标签'), disabled: !all },
      ]
    }

    /** The shell owns the open tabs across conversation navigation. */
    function bindSessionTabs(ctx, navigation) {
      if (!Menu) return
      ctx.inject(['sessions', 'uiWorkspace', 'workspaces'], function (child) {
        const { createPortal } = require('react-dom')
        const list = child.sessions.list
        const workspaces = child.workspaces.list
        const main = '[data-slot="main.conversation"]'
        const views = '[data-conversation-tabs]'
        const leading = '[data-conversation-header-leading]'
        const anchors = [main, views, leading].join(', ')
        const transcript = '[data-conversation-content], [data-dsh-ghost]'
        const rowSelector = '[role="treeitem"]:is([data-row-key^="session:"], [class*="_sessionRow"], [class*="_searchResultRow"])'
        const tabSelector = ':scope > [data-dsh-session-tab]'

        function TabsMenu({ menu, count, dismiss, select }) {
          React.useEffect(() => {
            // The portal is measured and revealed after its first render.
            const frame = requestAnimationFrame(() => {
              document.querySelector('.dshSessionTabs__menu:not([data-dsh-ghost]) [role="menuitem"]')?.focus({ preventScroll: true })
            })
            return () => cancelAnimationFrame(frame)
          }, [menu])
          return h(Menu, {
            open: true, anchor: null, portal: true, compact: true, autoFocus: true,
            listClassName: 'dshSessionTabs__menu', onClose: dismiss, onSelect: select,
            // DSH versions use either a point or a virtual rectangle for portal placement.
            anchorPoint: menu.point,
            getAnchorRect: () => ({ left: menu.point.x, right: menu.point.x, top: menu.point.y, bottom: menu.point.y }),
            items: tabCloseItems({ others: count > 1 }),
          })
        }

        function updateScrollEdges(track) {
          const max = track.scrollWidth - track.clientWidth
          const left = max > 0 ? track.scrollLeft + (getComputedStyle(track).direction === 'rtl' ? max : 0) : 0
          track.toggleAttribute('data-overflow-left', left > 1)
          track.toggleAttribute('data-overflow-right', max - left > 1)
        }

        function tabDropPosition({ track, button }, x, y, autoScroll = false) {
          const { left, right, top, bottom, width } = track.getBoundingClientRect()
          if (x < left || x >= right || y < top || y >= bottom) return null
          if (autoScroll && track.scrollWidth > track.clientWidth) {
            const edge = Math.min(24, width / 3)
            track.scrollLeft += (Math.max(0, x - right + edge) - Math.max(0, left + edge - x)) / 2
          }
          const rtl = getComputedStyle(track).direction === 'rtl'
          const buttons = Array.from(track.querySelectorAll(tabSelector))
          const before = buttons.find(candidate => {
            if (candidate === button) return false
            const bounds = candidate.getBoundingClientRect()
            const middle = bounds.left + bounds.width / 2
            return rtl ? x > middle : x < middle
          }) || null
          if (before === (buttons[buttons.indexOf(button) + 1] ?? null)) return null
          return before ? { button: before, side: 'start' } : { button: buttons.at(-1), side: 'end' }
        }

        function SessionTabs({ useRemoteAccess = () => true }) {
          useLocale(React)
          const canStartSession = useRemoteAccess('session/create')
          const preferences = React.useSyncExternalStore(navigation.subscribe, navigation.getState, navigation.getState)
          const [seat, setSeat] = React.useState(null)
          const [viewRow, setViewRow] = React.useState(null)
          const [onNewSessionPage, setOnNewSessionPage] = React.useState(false)
          const [active, setActive] = React.useState(null)
          const [tabs, setTabs] = React.useState([])
          const [menu, setMenu] = React.useState(null)
          const strip = React.useRef(null)
          const viewRowMargins = React.useRef(undefined)
          const drag = React.useRef(null)
          const suppressClick = React.useRef(false)

          React.useLayoutEffect(function () {
            if (getComputedStyle(document.body).getPropertyValue('--dsh-session-tabs').trim() !== '1') return
            let host = null, row = null, phase = null, findHost = true, frame = 0, lastActive, clicked, initialSession
            const phaseChanges = new MutationObserver(schedule)
            function sync() {
              frame = 0
              if (document.documentElement.getAttribute(MODE_ATTRIBUTE) === VANILLA) {
                host = null
                row = null
                phase = null
                phaseChanges.disconnect()
                findHost = true
                clicked = undefined
                setSeat(null)
                setViewRow(null)
                setMenu(null)
                return
              }
              if (findHost || !host?.isConnected) {
                const conversation = document.querySelector(main)
                const nextHost = conversation?.querySelector(leading)?.closest('header') || conversation?.querySelector(views) || null
                if (host !== nextHost) setMenu(null)
                host = nextHost
                row = host?.querySelector(views) || null
                const nextPhase = host?.closest('[data-phase]') || null
                if (phase !== nextPhase) {
                  phaseChanges.disconnect()
                  phase = nextPhase
                  if (phase) phaseChanges.observe(phase, { attributes: true, attributeFilter: ['data-phase'] })
                }
                findHost = false
                setSeat(host)
                setViewRow(row)
              }
              setOnNewSessionPage(phase?.getAttribute('data-phase') === 'hero')
              const snapshot = list.getSnapshot()
              const current = selectedSessionId(snapshot)
              const summary = snapshot.byId[current]
              const archived = workspaces.getSnapshot().archivedSessionIds || []
              // Opening the already-selected sidebar row can reopen a closed tab.
              const explicit = current && clicked === current
              // Skip the untouched welcome session until it becomes a conversation.
              if (initialSession === undefined && summary) initialSession = summary.blank ? current : null
              const opened = summary && (explicit || current !== initialSession || !summary.blank || host?.closest('[data-phase="active"]'))
              const add = opened && !archived.includes(current) && (current !== lastActive || explicit)
              const prepend = add && (navigation.getState().sessionNavigationNewSessionPosition === 'left') !==
                (getComputedStyle(host || document.body).direction === 'rtl')
              clicked = undefined
              if (opened) initialSession = null
              if (!current || opened) lastActive = current
              setActive(current)
              setTabs(previous => {
                const next = previous.flatMap(tab => {
                  const row = snapshot.byId[tab.id]
                  if (archived.includes(tab.id) || (!row && snapshot.phase === 'ready')) return []
                  const title = row?.title || row?.displayTitle || tab.title
                  return [title === tab.title ? tab : { ...tab, title }]
                })
                if (add && !next.some(tab => tab.id === current)) {
                  const tab = { id: current, title: summary.title || summary.displayTitle || current }
                  if (prepend) next.unshift(tab)
                  else next.push(tab)
                }
                return next.length === previous.length && next.every((tab, i) => tab === previous[i]) ? previous : next
              })
            }
            function schedule() { if (!frame) frame = requestAnimationFrame(sync) }
            function onRowClick(event) {
              const row = event.target.closest?.(rowSelector)
              if (!row || event.button !== 0 || row.closest('[data-dsh-ghost]')) return
              if (event.target.closest('button, [role="button"], [role="menuitem"], a')?.closest(rowSelector) === row) return
              clicked = row.getAttribute('data-row-key')?.slice('session:'.length)
                || (row.getAttribute('aria-selected') === 'true' ? lastActive : undefined)
              schedule()
            }
            const observer = new MutationObserver(records => {
              if ((host && !host.isConnected) || (row && !row.isConnected) || records.some(record => record.type === 'attributes' ||
                (!record.target.closest?.(transcript) && Array.from(record.addedNodes).some(node =>
                  node.nodeType === 1 && !node.matches(transcript) && (node.matches(anchors) || node.querySelector(anchors)))))) {
                findHost = true
                schedule()
              }
            })
            observer.observe(document.body, { childList: true, subtree: true })
            observer.observe(document.documentElement, { attributes: true, attributeFilter: [MODE_ATTRIBUTE] })
            document.addEventListener('click', onRowClick, true)
            const offList = list.subscribe(schedule)
            const offWorkspaces = workspaces.subscribe(schedule)
            sync()
            return function () {
              offList()
              offWorkspaces()
              observer.disconnect()
              phaseChanges.disconnect()
              document.removeEventListener('click', onRowClick, true)
              cancelAnimationFrame(frame)
            }
          }, [])

          const visible = Boolean(seat && tabs.length && preferences.sessionNavigationEnabled &&
            (!onNewSessionPage || preferences.sessionNavigationShowOnNewSession))

          function revealCurrent() {
            const track = strip.current
            const current = track?.querySelector('[aria-current="true"]')
            if (!current) return
            const viewport = track.getBoundingClientRect()
            let { left, right } = current.getBoundingClientRect()
            const next = current.nextElementSibling
            if (next?.matches('.dshSessionTabs__new')) {
              const add = next.getBoundingClientRect()
              const start = Math.min(left, add.left), end = Math.max(right, add.right)
              if (end - start <= viewport.width) { left = start; right = end }
            }
            if (right > viewport.right) track.scrollLeft += right - viewport.right
            else if (left < viewport.left) track.scrollLeft += left - viewport.left
          }
          // Keep the drop in view when only the order changes.
          const currentTab = tabs.find(tab => tab.id === active)
          React.useLayoutEffect(revealCurrent, [seat, currentTab, tabs.length, visible])
          React.useLayoutEffect(() => {
            const track = strip.current
            if (!track) return
            const update = () => updateScrollEdges(track)
            update()
            if (typeof ResizeObserver !== 'function') return
            const sizes = new ResizeObserver(update)
            sizes.observe(track)
            for (const tab of track.children) sizes.observe(tab)
            return () => sizes.disconnect()
          }, [seat, tabs, visible])

          React.useLayoutEffect(() => {
            const track = strip.current
            if (!track || seat.matches(views)) return
            // The header and its strip stay mounted when the native view row is hidden.
            if (viewRowMargins.current) Object.assign(track.style, viewRowMargins.current)
            if (!viewRow?.isConnected) return
            // Newer runtimes wrap the view list in the grid item for this row.
            const parent = viewRow.parentElement
            const row = parent !== seat && getComputedStyle(parent).display !== 'contents' ? parent : viewRow
            const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(align) : null
            function align() {
              const { direction, columnGap } = getComputedStyle(viewRow)
              const { marginBlockStart } = getComputedStyle(row)
              const rowBounds = row.getBoundingClientRect()
              let inset = 0
              for (const button of viewRow.children) {
                const bounds = button.getBoundingClientRect()
                if (bounds.width) inset = Math.max(inset, direction === 'rtl' ? rowBounds.right - bounds.left : bounds.right - rowBounds.left)
              }
              if (!inset) return
              viewRowMargins.current = { marginBlockStart, marginInlineStart: (inset + (parseFloat(columnGap) || 0)) + 'px' }
              Object.assign(track.style, viewRowMargins.current)
            }
            function observe() {
              sizes?.disconnect()
              sizes?.observe(viewRow)
              if (row !== viewRow) sizes?.observe(row)
              for (const button of viewRow.children) sizes?.observe(button)
              align()
            }
            const changes = new MutationObserver(observe)
            changes.observe(viewRow, { childList: true })
            observe()
            return () => { sizes?.disconnect(); changes.disconnect() }
          }, [seat, viewRow, visible])

          function finishDrag() {
            const moving = drag.current
            if (!moving) return
            drag.current = null
            cancelAnimationFrame(moving.frame)
            moving.marker?.removeAttribute('data-drop-side')
            moving.track.removeAttribute('data-dragging')
            moving.button.removeAttribute('data-dragging')
            if (moving.button.hasPointerCapture(moving.pointerId)) moving.button.releasePointerCapture(moving.pointerId)
          }
          React.useLayoutEffect(() => {
            if (!visible) {
              setMenu(null)
              suppressClick.current = false
              return
            }
            window.addEventListener('blur', finishDrag)
            return () => {
              window.removeEventListener('blur', finishDrag)
              finishDrag()
            }
          }, [seat, visible])

          function beginDrag(event) {
            if (!event.isPrimary || event.button !== 0) return
            finishDrag()
            suppressClick.current = false
            if (event.defaultPrevented || event.pointerType === 'touch' || tabs.length < 2) return
            const { currentTarget: button, pointerId, clientX: x, clientY: y } = event
            button.setPointerCapture(pointerId)
            drag.current = { button, track: strip.current, pointerId, startX: x, startY: y, x, y, frame: 0, marker: null }
          }

          function previewDrag() {
            const moving = drag.current
            if (!moving.button.isConnected) return finishDrag()
            const drop = tabDropPosition(moving, moving.x, moving.y, true)
            if (moving.marker !== drop?.button) moving.marker?.removeAttribute('data-drop-side')
            moving.marker = drop?.button
            if (drop && drop.button.getAttribute('data-drop-side') !== drop.side) {
              drop.button.setAttribute('data-drop-side', drop.side)
            }
            moving.frame = requestAnimationFrame(previewDrag)
          }

          function moveDrag(event) {
            const moving = drag.current
            if (!moving || moving.pointerId !== event.pointerId) return
            moving.x = event.clientX
            moving.y = event.clientY
            if (moving.frame || Math.hypot(moving.x - moving.startX, moving.y - moving.startY) < 5) return
            suppressClick.current = true
            moving.track.setAttribute('data-dragging', '')
            moving.button.setAttribute('data-dragging', '')
            setMenu(null)
            moving.frame = requestAnimationFrame(previewDrag)
          }

          function dropTab(event) {
            const moving = drag.current
            if (!moving || moving.pointerId !== event.pointerId) return
            const drop = moving.frame && tabDropPosition(moving, event.clientX, event.clientY)
            finishDrag()
            if (!drop) return
            const id = moving.button.dataset.dshSessionTab
            const before = drop.side === 'start' ? drop.button.dataset.dshSessionTab : null
            setTabs(previous => {
              const from = previous.findIndex(tab => tab.id === id)
              const to = before === null ? previous.length : previous.findIndex(tab => tab.id === before)
              if (from < 0 || to < 0 || to === from || to === from + 1) return previous
              const next = previous.slice()
              const [tab] = next.splice(from, 1)
              next.splice(to > from ? to - 1 : to, 0, tab)
              return next
            })
          }

          if (!visible) return null
          function openMenu(event, id, keyboard) {
            event.preventDefault()
            event.stopPropagation()
            const button = event.currentTarget
            const rect = keyboard ? button.getBoundingClientRect() : null
            const point = rect ? { x: rect.left, y: rect.bottom } : { x: event.clientX, y: event.clientY }
            setMenu({ id, button, point })
          }
          function dismissMenu() {
            if (document.activeElement?.closest('.dshSessionTabs__menu')) menu.button.focus({ preventScroll: true })
            setMenu(null)
          }
          function closeTabs(action) {
            const buttons = Array.from(strip.current.querySelectorAll(tabSelector))
            const index = buttons.indexOf(menu.button)
            const nextFocus = action === 'others' ? menu.button : action === 'one' ? buttons[index + 1] || buttons[index - 1] : null
            const keepTab = tab => action === 'others' ? tab.id === menu.id : action === 'one' && tab.id !== menu.id
            const current = selectedSessionId(list.getSnapshot())
            const closesCurrent = tabs.some(tab => tab.id === current && !keepTab(tab))
            setTabs(previous => previous.filter(keepTab))
            setMenu(null)
            const focus = nextFocus || seat.querySelector('.dshConversationViewToggle, button[aria-selected="true"]')
            focus?.focus()
            if (!nextFocus) child.uiWorkspace.startSession()
            else if (closesCurrent) child.uiWorkspace.openSession(nextFocus.dataset.dshSessionTab)
          }
          const bar = h('div', {
            className: 'dshSessionTabs', role: 'group', 'aria-label': t('会话标签'), ref: strip,
            'data-dsh-multiple-tabs': tabs.length > 1 ? '' : undefined,
            onPointerMove: moveDrag,
            onPointerUp: dropTab,
            onPointerCancel: event => { if (drag.current?.pointerId === event.pointerId) finishDrag() },
            onLostPointerCapture: event => { if (drag.current?.pointerId === event.pointerId) finishDrag() },
            onClickCapture: event => {
              // Pointer capture can still deliver a click to the dragged button.
              if (!suppressClick.current || !event.detail) return
              event.preventDefault()
              event.stopPropagation()
              suppressClick.current = false
            },
            onScroll: event => updateScrollEdges(event.currentTarget),
            onWheel: event => {
              const track = event.currentTarget
              if (!event.deltaX && !event.ctrlKey && !event.shiftKey && event.deltaY && track.scrollWidth > track.clientWidth) {
                track.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? track.clientWidth : 1)
              }
            },
            onTransitionEnd: event => { if (event.propertyName === 'min-width' && !drag.current?.frame) revealCurrent() },
          }, tabs.map(tab => {
            const icon = h('svg', { className: 'dshSessionTabs__icon', width: 15, height: 15, viewBox: '0 0 16 16', 'aria-hidden': 'true' },
              h('path', { d: 'M3.5 2.5H12A1.5 1.5 0 0 1 13.5 4v5a1.5 1.5 0 0 1-1.5 1.5H7l-3.5 3v-3A1.5 1.5 0 0 1 2 9V4a1.5 1.5 0 0 1 1.5-1.5ZM5 5.5h5.5M5 8h4',
                fill: 'none', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round' }))
            return h('button', {
              key: tab.id, className: 'dshSessionTabs__tab', type: 'button', title: tab.title,
              'data-dsh-session-tab': tab.id,
              'aria-label': tab.title, 'aria-current': tab.id === active ? 'true' : undefined,
              'aria-haspopup': 'menu', 'aria-expanded': menu?.id === tab.id,
              onPointerDown: beginDrag,
              onClick: () => { if (tab.id !== selectedSessionId(list.getSnapshot())) child.uiWorkspace.openSession(tab.id) },
              onContextMenu: event => openMenu(event, tab.id, event.clientX === 0 && event.clientY === 0),
              onKeyDown: event => {
                if (event.key === 'Escape' && drag.current?.frame) {
                  event.preventDefault()
                  event.stopPropagation()
                  finishDrag()
                } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) openMenu(event, tab.id, true)
              },
            }, h('span', { className: 'dshSessionTabs__title', 'aria-hidden': 'true' }, tab.title), icon)
          }), canStartSession && h('button', {
            className: 'dshSessionTabs__new', type: 'button', title: t('新建会话'), 'aria-label': t('新建会话'),
            onPointerDown: () => { suppressClick.current = false },
            onClick: () => child.uiWorkspace.startSession(),
          }, '+'))
          return h(React.Fragment, null, createPortal(bar, seat), menu && tabs.some(tab => tab.id === menu.id) &&
            h(TabsMenu, { menu, count: tabs.length, dismiss: dismissMenu, select: closeTabs }))
        }

        child.slots.inject('shell.overlay', function () {
          return child.slots.register({ name: 'shell.overlay', id: 'desktop-session-tabs' }, SessionTabs)
        })
      })
    }

    function bindSidebarTabMenu(ctx) {
      if (!Menu) return
      ctx.inject(['sidebarRight'], child => {
        const side = child.sidebarRight
        const sourceSlot = 'sidebar.right.tab.menu.item'
        const itemSlot = 'desktop.sidebar.tab.menu.item'
        const batchClose = Symbol.for('dsh-desktop.close-sidebar-tabs')
        const desktop = () => document.documentElement.getAttribute(MODE_ATTRIBUTE) !== VANILLA

        function closeableTabs(sessionId) {
          const seat = '[data-sidebar-right-session="' + CSS.escape(sessionId) + '"]'
          return side.tabsIn(sessionId).filter(tab => tab.kind !== 'guide' ||
            document.querySelector(seat + ' [data-dockkit-tab-close="' + CSS.escape(tab.id) + '"]'))
        }

        function closeError(error) {
          document.dispatchEvent(new CustomEvent('dsh-desktop:report', { detail: {
            message: error?.message || t('操作失败，请重试'), error: true,
          } }))
        }

        function SidebarTabMenu({ SessionProvider, renderSlot }) {
          useLocale(React)
          const [target, setTarget] = React.useState(null)
          React.useSyncExternalStore(side.openTabs.subscribe, side.openTabs.getSnapshot, side.openTabs.getSnapshot)
          const dismiss = React.useCallback(() => {
            setTarget(null)
            if (target?.trigger.isConnected) target.trigger.focus({ preventScroll: true })
          }, [target])
          React.useLayoutEffect(() => {
            function show(event, trigger) {
              if (!desktop()) return false
              const sessionId = trigger.closest('[data-sidebar-right-session]')?.dataset.sidebarRightSession
              if (!sessionId || side.mounted.getSnapshot() !== sessionId) return false
              const tab = side.tabsIn(sessionId).find(tab => tab.id === trigger.dataset.dockkitTab)
              if (!tab) return false
              const rect = trigger.getBoundingClientRect()
              const point = event.clientX || event.clientY
                ? { x: event.clientX, y: event.clientY } : { x: rect.left, y: rect.bottom }
              trigger.focus({ preventScroll: true })
              setTarget({ tab, sessionId, trigger, point,
                anchor: () => ({ left: point.x, right: point.x, top: point.y, bottom: point.y }) })
              return true
            }
            function openWithKeyboard(event) {
              if (!desktop() || event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
                  !(event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) return
              const trigger = event.target.closest?.('[data-sidebar-right-session] [data-dockkit-tab]')
              if (!trigger) return
              event.preventDefault()
              event.stopPropagation()
              trigger.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
            }
            function modeChanged() { if (!desktop()) setTarget(null) }
            window.__DSH_SIDEBAR_TAB_MENU__ = show
            document.addEventListener('keydown', openWithKeyboard, true)
            document.addEventListener(CHANGE_EVENT, modeChanged)
            return () => {
              if (window.__DSH_SIDEBAR_TAB_MENU__ === show) delete window.__DSH_SIDEBAR_TAB_MENU__
              document.removeEventListener('keydown', openWithKeyboard, true)
              document.removeEventListener(CHANGE_EVENT, modeChanged)
            }
          }, [])
          React.useEffect(() => {
            if (!target) return
            const frame = requestAnimationFrame(() => document.querySelector('.dshSidebarTabMenu:not([data-dsh-ghost]) button:not(:disabled)')?.focus({ preventScroll: true }))
            const observer = new MutationObserver(() => {
              if (!target.trigger.isConnected || target.trigger.closest('[hidden], [aria-hidden="true"]')) setTarget(null)
            })
            observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'aria-hidden'] })
            return () => {
              cancelAnimationFrame(frame)
              observer.disconnect()
            }
          }, [target])
          if (!target || !desktop()) return null

          const { tab, sessionId } = target
          const closeable = closeableTabs(sessionId)
          const items = tabCloseItems({
            one: closeable.some(candidate => candidate.id === tab.id),
            others: closeable.some(candidate => candidate.id !== tab.id),
            all: closeable.length > 0,
          })
          function select(action) {
            dismiss()
            if (side.mounted.getSnapshot() !== sessionId) return
            const targets = closeableTabs(sessionId).filter(candidate =>
              action === 'all' || (action === 'one' ? candidate.id === tab.id : candidate.id !== tab.id))
            // A guide can only be closed while another docked tab is available.
            const ids = targets.sort((a, b) => Number(b.kind === 'guide') - Number(a.kind === 'guide')).map(candidate => candidate.id)
            try {
              if (action === 'others') side.focus(tab.id)
              if (side[batchClose]) side[batchClose](sessionId, ids, closeError)
              else for (const id of ids) side.closeIn(sessionId, id)
            } catch (error) { closeError(error) }
          }
          return h(Menu, { open: true, anchor: null, portal: true, compact: true, autoFocus: true,
            listClassName: 'dshSidebarTabMenu', anchorPoint: target.point, getAnchorRect: target.anchor,
            items, onClose: dismiss, onSelect: select,
            children: h(SessionProvider, null, renderSlot(itemSlot, { tab, dismiss })),
          })
        }

        // Keep session-scoped extensions (including terminal restart/switch rows)
        // inside the same menu on both the old dock and the new registry runtime.
        child.slots.inject(sourceSlot, () => child.slots.inject('shell.overlay', () => {
          const remove = child.slots.register({ name: 'shell.overlay', id: 'desktop-sidebar-tab-menu',
            children: { [itemSlot]: child.slots.spec(sourceSlot) },
          }, SidebarTabMenu)
          let mirrored = []
          function sync() {
            mirrored.reverse().forEach(dispose => dispose())
            mirrored = child.slots.entriesOfSlot(sourceSlot).map(entry => child.slots.register({
              ...entry.options, name: itemSlot, inject: entry.inject, locale: entry.locale, store: entry.store,
            }, entry.component))
          }
          sync()
          const off = child.slots.subscribe(sourceSlot, sync)
          return () => { off(); mirrored.reverse().forEach(dispose => dispose()); remove() }
        }))
      })
    }

    /** Give the terminal guide the same short title as the other sidebar entries. */
    function bindTerminalGuide(ctx) {
      if (typeof ctx.slots.entries !== 'function' || typeof ctx.slots.subscribe !== 'function') return
      var slot = 'sidebar.right.tab.guide.entry'
      ctx.slots.inject(slot, function () {
        var original, remove, syncing = false, disposed = false
        function TerminalGuide(props) {
          useLocale(React)
          return h(original.component, Object.assign({}, props, { title: t('终端') }))
        }
        function sync() {
          if (disposed || syncing) return
          syncing = true
          try {
            var next = document.documentElement.getAttribute(MODE_ATTRIBUTE) === VANILLA ? undefined :
              ctx.slots.entries(slot).find(function (entry) {
                return entry.options.key === '@deepseek-ai/dsh-client-ui-sidebar-terminal' && entry.component !== TerminalGuide
              })
            if (next === original) return
            if (remove) { var off = remove; remove = undefined; off() }
            original = next
            if (!next) return
            remove = ctx.slots.register(Object.assign({}, next.options, {
              name: slot, priority: (next.options.priority || 0) - 1,
              inject: next.inject, locale: next.locale, store: next.store,
            }), TerminalGuide)
          } finally { syncing = false }
        }
        var unsubscribe = ctx.slots.subscribe(slot, sync)
        var observer = new MutationObserver(sync)
        observer.observe(document.documentElement, { attributes: true, attributeFilter: [MODE_ATTRIBUTE] })
        sync()
        return function () {
          disposed = true
          observer.disconnect()
          unsubscribe()
          if (remove) remove()
        }
      })
    }

    /** Keep the account launcher intact and add a separate settings action beside it. */
    function bindSettingsLauncher(ctx) {
      var IconSettings = primitives && (primitives.IconSettingsOutline16 || primitives.IconSettingsOutlineRegular || primitives.IconSettingsOutlineMedium)
      if (!IconSettings || typeof ctx.slots.entries !== 'function' || typeof ctx.slots.subscribe !== 'function') return
      var slot = 'settings.launcher'
      ctx.slots.inject(slot, function () {
        var original, delegate, remove, syncing = false, disposed = false
        function SettingsLauncher(props) {
          useLocale(React)
          var button = h('button', {
            type: 'button',
            className: 'dshSidebarSettings__button',
            'aria-label': t('设置'),
            'aria-haspopup': 'dialog',
            'aria-expanded': props.settingsOpen,
            'aria-keyshortcuts': props.settingsShortcut?.aria,
            onClick: props.openSettings,
          }, h(IconSettings, { size: 18 }))
          return h(React.Fragment, null,
            h(delegate ? delegate.component : original.component, Object.assign({}, props, { hasDesktopSettingsLauncher: !!props.wide })),
            props.wide && h('span', { className: 'dshSidebarSettings' }, Tooltip
              ? h(Tooltip, { label: t('设置'), shortcutKeys: props.settingsShortcut?.keys, disabled: props.settingsOpen }, button)
              : button))
        }
        SettingsLauncher.__dshSettingsLauncher = true
        function sync() {
          if (disposed || syncing) return
          syncing = true
          try {
            var next = document.documentElement.getAttribute(MODE_ATTRIBUTE) === VANILLA ? undefined :
              ctx.slots.entries(slot).filter(function (entry) { return entry.component !== SettingsLauncher })
                .sort(function (a, b) { return (a.options.priority || 0) - (b.options.priority || 0) })[0]
            if (next === original) return
            if (remove) { var off = remove; remove = undefined; off() }
            original = next
            delegate = undefined
            if (!next) return
            delegate = window.__DSH_SLOT_CHILDREN__?.(React, ctx.slots, next, 'desktop.settings')
            var unregister = ctx.slots.register(Object.assign({}, next.options, {
              name: slot, priority: (next.options.priority || 0) - 1,
              inject: next.inject, locale: next.locale, store: next.store,
              children: delegate?.children,
            }), SettingsLauncher)
            var unmount
            try { unmount = delegate?.mount() } catch (error) { unregister(); throw error }
            remove = function () { unmount?.(); unregister() }
          } finally { syncing = false }
        }
        var unsubscribe = ctx.slots.subscribe(slot, sync)
        var modeObserver = new MutationObserver(sync)
        modeObserver.observe(document.documentElement, { attributes: true, attributeFilter: [MODE_ATTRIBUTE] })
        sync()
        return function () {
          disposed = true
          modeObserver.disconnect()
          unsubscribe()
          if (remove) remove()
        }
      })
    }

    // Decode common audio formats once at import and persist a bounded mono WAV.
    // Native playback then needs no browser, file path, or codec installation.
    async function importNotificationAudio(file) {
      if (file.size > 10 * 1024 * 1024) throw new Error(t('音频文件不能超过 10 MB'))
      var audio = new (window.AudioContext || window.webkitAudioContext)()
      try {
        var decoded = await audio.decodeAudioData(await file.arrayBuffer())
        if (!decoded.length || !Number.isFinite(decoded.duration) || decoded.duration > 30) {
          throw new Error(t('请选择不超过 30 秒的音频'))
        }
        var count = Math.ceil(decoded.duration * 22050)
        var offline = new OfflineAudioContext(1, count, 22050)
        var source = offline.createBufferSource()
        source.buffer = decoded; source.connect(offline.destination); source.start()
        var rendered = await offline.startRendering(), samples = rendered.getChannelData(0)
        var bytes = new Uint8Array(44 + samples.length * 2), view = new DataView(bytes.buffer)
        function textAt(offset, text) { for (var i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i) }
        textAt(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); textAt(8, 'WAVEfmt ')
        view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
        view.setUint32(24, 22050, true); view.setUint32(28, 44100, true)
        view.setUint16(32, 2, true); view.setUint16(34, 16, true); textAt(36, 'data')
        view.setUint32(40, samples.length * 2, true)
        for (var i = 0; i < samples.length; i++) {
          var sample = Math.max(-1, Math.min(1, samples[i]))
          view.setInt16(44 + i * 2, sample * (sample < 0 ? 32768 : 32767), true)
        }
        var binary = ''
        for (var i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192))
        return 'data:audio/wav;base64,' + btoa(binary)
      } finally { await audio.close() }
    }

    function createSoundSection(scope) {
      var subscribe = function (listener) { return scope.subscribe(listener) }
      var getSnapshot = function () { return scope.getSnapshot() }
      return function SoundSection() {
        useLocale(React)
        var snapshot = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
        var saved = snapshot.value?.notifications || {}
        var preferences = { enabled: true, soundEnabled: true, sound: 'system', customName: '', customAudio: '', ...saved }
        var pending = React.useState(false), busy = pending[0], setBusy = pending[1]
        var issue = React.useState(''), error = issue[0], setError = issue[1]
        var playback = React.useState(false), playing = playback[0], setPlaying = playback[1]
        var input = React.useRef(null), live = React.useRef(true), previewing = React.useRef(false), timer = React.useRef(null)
        var previewAudio = React.useRef(null)
        var unavailable = snapshot.status !== 'ready' || snapshot.mode === 'memory'
        var disabled = busy || unavailable
        var muted = !preferences.enabled || !preferences.soundEnabled
        function stop() {
          clearTimeout(timer.current)
          previewAudio.current?.pause(); previewAudio.current = null
          if (previewing.current) window.__TAURI__?.core?.invoke('stop_notification_sound').catch(function () {})
          previewing.current = false
          if (live.current) setPlaying(false)
        }
        React.useEffect(function () {
          live.current = true
          return function () { live.current = false; stop() }
        }, [])
        async function save(patch) {
          stop(); setBusy(true); setError('')
          try {
            var current = scope.getSnapshot()
            if (current.status !== 'ready' || current.mode === 'memory') throw new Error('unavailable')
            var accepted = await scope.set('notifications', { ...preferences, ...current.value?.notifications, ...patch })
            if (accepted === false) throw new Error('refused')
          } catch (error) {
            if (live.current) setError(t('声音提醒设置保存失败，请重试。'))
          } finally { if (live.current) setBusy(false) }
        }
        async function upload(file) {
          if (!file) return
          stop(); setBusy(true); setError('')
          try {
            var data = await importNotificationAudio(file)
            if (live.current) await save({ sound: 'custom', customName: file.name.slice(0, 255), customAudio: data })
          } catch (error) {
            if (live.current) setError(error instanceof DOMException ? t('无法读取音频，请选择有效的 MP3、WAV、OGG 或 M4A 文件。') : error.message)
          } finally { if (live.current) setBusy(false) }
        }
        async function preview() {
          if (playing) { stop(); return }
          setError(''); setPlaying(true)
          try {
            if (window.__TAURI__?.core?.invoke) {
              previewing.current = true
              await window.__TAURI__.core.invoke('preview_notification_sound', { preferences: preferences })
              if (!live.current) { stop(); return }
              var duration = preferences.sound === 'custom' ? (atob(preferences.customAudio.split(',')[1]).length - 44) / 44100 : 1
              timer.current = setTimeout(function () { previewing.current = false; if (live.current) setPlaying(false) }, duration * 1000 + 300)
            } else if (preferences.sound === 'custom') {
              var audio = new Audio(preferences.customAudio)
              previewAudio.current = audio
              audio.onended = function () { if (live.current) setPlaying(false) }
              await audio.play()
            } else { throw new Error('desktop-required') }
          } catch (error) {
            stop()
            if (live.current) setError(t('无法播放音效，请在桌面应用中重试并检查系统声音设置。'))
          }
        }
        function toggle(title, hint, field) {
          var checked = preferences[field]
          var props = { checked: checked, disabled: disabled || (field === 'soundEnabled' && !preferences.enabled),
            label: title, onChange: function (next) { save({ [field]: next }) } }
          return h('div', { className: 'dshSound__row' },
            h('div', null, h('div', { className: 'dshSound__label' }, title), h('p', { className: 'dshSound__hint' }, hint)),
            Switch ? h(Switch, props) : h('input', { type: 'checkbox', role: 'switch', 'aria-label': title,
              checked: checked, disabled: props.disabled, onChange: function (event) { props.onChange(event.target.checked) } }))
        }
        return h('div', { className: 'dshSound', 'aria-busy': busy },
          toggle(t('开启提醒'), t('任务完成、出错或需要确认时显示桌面通知'), 'enabled'),
          toggle(t('播放声音'), t('收到提醒时播放所选音效'), 'soundEnabled'),
          h('fieldset', { className: 'dshSound__effects', disabled: disabled || muted },
            h('legend', { className: 'dshSound__label' }, t('提醒音效')),
            h('div', { className: 'dshSound__options', role: 'group', 'aria-label': t('提醒音效') },
              [['system', t('系统'), t('使用 Windows 通知声音')], ['default', t('默认'), t('轻柔的双音提示')], ['custom', t('自定义'), t('使用自己的音频')]].map(function (option) {
                return h('button', { key: option[0], type: 'button', className: 'dshSound__option', 'aria-pressed': preferences.sound === option[0],
                  onClick: function () { stop(); if (option[0] === 'custom' && !preferences.customAudio) input.current?.click(); else save({ sound: option[0] }) } },
                  h('span', null, option[1]), h('small', null, option[2]))
              })),
            h('input', { ref: input, type: 'file', hidden: true, accept: 'audio/*,.mp3,.wav,.ogg,.m4a,.flac',
              'aria-label': t('上传自定义音频'), onChange: function (event) { var file = event.target.files?.[0]; event.target.value = ''; upload(file) } }),
            h('div', { className: 'dshSound__actions' },
              h('button', { type: 'button', onClick: preview }, playing ? t('停止试听') : t('试听音效')),
              h('button', { type: 'button', onClick: function () { input.current?.click() } }, preferences.customAudio ? t('更换音频') : t('上传音频')),
              preferences.customAudio ? h('button', { type: 'button', onClick: function () { save({ sound: preferences.sound === 'custom' ? 'system' : preferences.sound, customAudio: '', customName: '' }) } }, t('移除音频')) : null),
            preferences.customName ? h('p', { className: 'dshSound__filename', title: preferences.customName }, preferences.customName) : null,
            h('p', { className: 'dshSound__hint' }, t('支持 MP3、WAV、OGG、M4A 等格式，最长 30 秒、最大 10 MB。导入后无需保留原文件。'))),
          unavailable ? h('p', { role: 'status', className: 'dshSound__hint' }, t('请在桌面应用中修改声音提醒设置')) : null,
          error ? h('p', { role: 'alert', className: 'dshSound__error' }, error) : null)
      }
    }

    function sessionNavigationSettings(section) {
      return {
        sessionNavigationEnabled: section?.sessionNavigationEnabled !== false,
        sessionNavigationShowOnNewSession: section?.sessionNavigationShowOnNewSession !== false,
        sessionNavigationNewSessionPosition: section?.sessionNavigationNewSessionPosition === 'left' ? 'left' : 'right',
      }
    }

    function createSessionNavigationSection(scope, navigation, checkSaved) {
      return function SessionNavigationSection() {
        useLocale(React)
        const settings = React.useSyncExternalStore(navigation.subscribe, navigation.getState, navigation.getState)
        const [busy, setBusy] = React.useState(false)
        const [saveFailed, setSaveFailed] = React.useState(false)
        const [positionOpen, setPositionOpen] = React.useState(false)
        const disabled = busy || !settings.ready
        const optionsDisabled = disabled || !settings.sessionNavigationEnabled
        const showPositionMenu = positionOpen && !optionsDisabled

        React.useEffect(() => {
          if (optionsDisabled) setPositionOpen(false)
        }, [optionsDisabled])

        async function save(field, value) {
          setBusy(true)
          setSaveFailed(false)
          try { checkSaved(await scope.set(field, value)) }
          catch { setSaveFailed(true) }
          finally { setBusy(false) }
        }

        function toggle(label, field, unavailable) {
          const checked = settings[field]
          const onChange = value => save(field, value)
          return h('div', { className: 'dshSessionNavigation__row' },
            h('span', null, label),
            Switch ? h(Switch, { label, checked, disabled: unavailable, onChange }) :
              h('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked, disabled: unavailable,
                onChange: event => onChange(event.target.checked) }))
        }

        const positionLabel = t('新会话位置')
        const position = settings.sessionNavigationNewSessionPosition
        const positions = [{ id: 'left', label: t('最左') }, { id: 'right', label: t('最右') }]
        const selectedLabel = positions.find(item => item.id === position)?.label
        const positionProps = { className: 'dshSessionNavigation__position', 'aria-label': positionLabel, disabled: optionsDisabled }
        function selectPosition(value) {
          setPositionOpen(false)
          if (value !== position) save('sessionNavigationNewSessionPosition', value)
        }

        return h('div', { className: 'dshSessionNavigation', 'aria-busy': busy },
          toggle(t('启用会话导航'), 'sessionNavigationEnabled', disabled),
          toggle(t('在新会话显示'), 'sessionNavigationShowOnNewSession', optionsDisabled),
          h('div', { className: 'dshSessionNavigation__row' },
            h('span', null, positionLabel),
            Menu ? h(Menu, {
              open: showPositionMenu, onClose: () => setPositionOpen(false), onSelect: selectPosition,
              items: positions, selectedId: position, portal: true, align: 'end', autoFocus: true,
              anchor: h('button', {
                ...positionProps, type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': showPositionMenu,
                'aria-description': selectedLabel,
                onClick: () => setPositionOpen(open => !open),
                onKeyDown: event => {
                  if (showPositionMenu || !['ArrowDown', 'ArrowUp'].includes(event.key)) return
                  event.preventDefault()
                  setPositionOpen(true)
                },
              }, selectedLabel, ChevronDown && h(ChevronDown, { 'aria-hidden': true })),
            }) : h('select', { ...positionProps, value: position, onChange: event => selectPosition(event.target.value) },
              positions.map(({ id, label }) => h('option', { key: id, value: id }, label)))),
          saveFailed ? h('p', { className: 'dshSessionNavigation__error', role: 'alert' }, t('会话导航设置保存失败，请重试。')) : null)
      }
    }

    function bindMarkdownImageMenu(ctx) {
      if (!Menu || typeof primitives?.ImageLightbox !== 'function') return
      ctx.inject(['sidebarRight', 'remote', 'remote.session'], function (child) {
        const { sidebarRight, remote } = child
        const fileRoute = new URL('api/file', document.baseURI)
        const refreshes = new WeakMap()
        let menuId = 0
        let refreshId = 0

        // File operations moved out of the Session API in newer runtimes.
        function desktopFiles() {
          return child.get?.('remote.desktopFiles') || {
            canOpen: () => remote.session.canOpenWorkspacePath(),
            applications: (request, signal) => remote.session.workspacePathApplications(request, signal),
            open: request => remote.session.openWorkspacePath(request),
          }
        }

        function imagePath(url) {
          if (url.protocol !== fileRoute.protocol || url.host !== fileRoute.host || url.pathname !== fileRoute.pathname) return null
          const path = url.searchParams.get('path')
          return path && /^(?:[a-z]:[/\\]|\/(?![/\\]))/i.test(path) && !/[\x00-\x1f\x7f]/.test(path) ? path : null
        }

        async function refresh(target) {
          const url = new URL(target.source)
          const revision = ++refreshId
          refreshes.set(target.image, revision)
          url.searchParams.set('_dsh_image_refresh', `${Date.now()}-${revision}`)
          const fresh = new Image()
          fresh.referrerPolicy = target.image.referrerPolicy
          fresh.src = url.href
          await fresh.decode()
          if (refreshes.get(target.image) === revision && target.image.isConnected && target.image.src === target.source) {
            target.image.src = url.href
          }
        }

        function openTab(target) {
          const paneId = target.image.closest('[data-dockkit-pane]')?.dataset.dockkitPane
          const options = { paneId, revealIfOpened: false }
          if (target.path) {
            const address = target.image.closest('[data-textpreview-url]').dataset.textpreviewUrl
            const session = /^dsh-resource:\/\/file\/session\/([^/]+)\//.exec(address)?.[1]
              || encodeURIComponent(sidebarRight.mounted.getSnapshot())
            sidebarRight.openResource(`dsh-resource://file/session/${session}/${encodeURIComponent(target.path)}`, options)
          } else {
            sidebarRight.openTab('browser', { ...options, params: { url: target.source } })
          }
        }

        function reportError(error) {
          document.dispatchEvent(new CustomEvent('dsh-desktop:report', { detail: {
            message: t('图片操作失败：') + (error?.message || String(error)), error: true,
          } }))
        }

        function ImageActions({ target, onClose, onView }) {
          const [native, setNative] = React.useState(null)
          const dismiss = React.useCallback(() => {
            onClose()
            if (target.focus?.isConnected) target.focus.focus({ preventScroll: true })
          }, [onClose, target])
          React.useEffect(() => {
            if (!target.path) return
            const abort = new AbortController()
            void (async () => {
              let available = false
              try {
                const result = await target.files.canOpen()
                if (abort.signal.aborted) return
                available = result.ok && result.value
                setNative({ available, apps: null })
                if (!available) return
                const apps = await target.files.applications({ path: target.path }, abort.signal)
                if (!apps.ok) throw apps.error
                if (!abort.signal.aborted) setNative({ available, apps: apps.value })
              } catch {
                if (!abort.signal.aborted) setNative({ available, apps: [], failed: true })
              }
            })()
            return () => abort.abort()
          }, [target])
          React.useEffect(() => {
            // The portalled menu can receive focus once its position is set.
            const frame = requestAnimationFrame(() => {
              const menu = document.querySelector('.dshMarkdownImageMenu:not([data-dsh-ghost])')
              menu?.setAttribute('aria-label', t('图片操作'))
              menu?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
            })
            const observer = new MutationObserver(() => {
              if (!target.image.isConnected || !target.image.getClientRects().length || target.image.closest('[hidden], [aria-hidden="true"]')) onClose()
            })
            observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'aria-hidden'] })
            return () => { cancelAnimationFrame(frame); observer.disconnect() }
          }, [target, onClose])

          const applications = native?.apps?.map(app => ({
            id: 'app:' + app.id, label: app.default ? t('{0}（默认）', [app.name]) : app.name,
            icon: app.icon ? h('img', { src: app.icon, width: 16, height: 16, alt: '' }) : undefined,
          }))
          const canOpenWith = target.path && native?.available !== false
          const openWith = applications?.length ? applications : [{ id: 'unavailable', disabled: true,
            label: t(native?.failed ? '应用列表读取失败' : native?.apps ? '没有可用的应用' : '正在加载…') }]
          const items = [
            { id: 'view', label: t('查看') },
            { id: 'tab', label: t('在新标签页打开') },
            { id: 'open', label: t('打开...'), disabled: !canOpenWith, submenu: canOpenWith ? openWith : undefined },
            { id: 'copy', label: t('复制图片'),
              disabled: typeof window.__TAURI__?.core?.invoke !== 'function' && (!navigator.clipboard?.write || typeof ClipboardItem !== 'function') },
            { id: 'refresh', label: t('刷新图片') },
            { id: 'reveal', label: t('打开所在位置'), disabled: !native?.available },
          ]
          const select = async id => {
            dismiss()
            if (!target.image.isConnected) return
            try {
              if (id === 'view') onView(target)
              else if (id === 'tab') openTab(target)
              else if (id === 'copy') await target.copy(target.source)
              else if (id === 'refresh') await refresh(target)
              else {
                const path = target.path
                const result = await target.files.open(id === 'reveal'
                  ? { path, action: 'reveal' } : { path, application: id.slice(4) })
                if (!result.ok) throw result.error
              }
            } catch (error) { reportError(error) }
          }
          return h(Menu, { open: true, anchor: null, portal: true, compact: true, autoFocus: true,
            // Current runtimes use CSS anchors; older ones measure a virtual rect.
            listClassName: 'dshMarkdownImageMenu', anchorPoint: target.point, getAnchorRect: target.anchor,
            items, onClose: dismiss, onSelect: select })
        }

        function MarkdownImageSurfaces() {
          useLocale(React)
          const [target, setTarget] = React.useState(null)
          const [viewer, setViewer] = React.useState(null)
          const closeMenu = React.useCallback(() => setTarget(null), [])
          const closeViewer = React.useCallback(() => setViewer(null), [])
          React.useLayoutEffect(() => {
            function show(event, image, copy) {
              const source = image.currentSrc || image.src
              if (!source) return false
              const url = new URL(source)
              const path = imagePath(url)
              if (!path && !['http:', 'https:'].includes(url.protocol)) return false
              const { clientX: x, clientY: y } = event
              setTarget({ id: ++menuId, image, source, path, copy, files: desktopFiles(), focus: document.activeElement, point: { x, y },
                anchor: () => ({ left: x, right: x, top: y, bottom: y }) })
              return true
            }
            function modeChanged() {
              if (document.documentElement.getAttribute('data-dsh-ui') === 'vanilla') {
                closeMenu()
                closeViewer()
              }
            }
            window.__DSH_MARKDOWN_IMAGE_MENU__ = show
            document.addEventListener(CHANGE_EVENT, modeChanged)
            return () => {
              if (window.__DSH_MARKDOWN_IMAGE_MENU__ === show) delete window.__DSH_MARKDOWN_IMAGE_MENU__
              document.removeEventListener(CHANGE_EVENT, modeChanged)
            }
          }, [closeMenu, closeViewer])
          return h(React.Fragment, null,
            target && h(ImageActions, { key: target.id, target, onClose: closeMenu, onView: setViewer }),
            viewer && h(primitives.ImageLightbox, { src: viewer.source, alt: viewer.image.alt, onClose: closeViewer,
              labels: { dialog: t('图片预览'), close: t('关闭图片预览') } }))
        }

        child.slots.inject('shell.overlay', () => child.slots.register({ name: 'shell.overlay', id: 'desktop-markdown-image-menu' }, MarkdownImageSurfaces))
      })
    }

    function bindDesktop(ctx, navigation) {
      bindTerminalGuide(ctx)
      bindSettingsLauncher(ctx)
      bindTranscriptViewport(ctx)
      bindConversationTabs(ctx)
      bindResidentConversationHeader(ctx)
      bindSessionTabs(ctx, navigation)
      bindSidebarTabMenu(ctx)
      bindMarkdownImageMenu(ctx)
      ctx.effect(bindImagePreviews, 'desktop image previews')
      if (Tooltip) {
        var TriggerMenuTooltips = createTriggerMenuTooltips()
        ctx.slots.inject('shell.overlay', function () {
          return ctx.slots.register({ name: 'shell.overlay', id: 'desktop-trigger-tooltips' }, TriggerMenuTooltips)
        })
      }
    }

    function apply(ctx) {
      const navigation = createStore({ ...sessionNavigationSettings(), ready: false })
      const mode = window.__DSH_UI_MODE__
      if (mode) ctx.effect(() => mode.mount(ctx, inject, child => bindDesktop(child, navigation)), 'desktop UI contributions')
      else bindDesktop(ctx, navigation)
      ctx.inject(['configForms'], function (child) {
        applySettings(child, child.configForms.get('desktop-appearance'), navigation)
      })
      ctx.inject(['settingsScope'], function (child) {
        applySettings(child, child.settingsScope.bind({ namespace: 'desktop-appearance' }), navigation)
      })
    }

    function applySettings(ctx, scope, navigation) {
      var theme = ctx.theme

      // configForms returns false for refused writes; the old scope resolves void.
      function checkSaved(accepted) {
        if (accepted === false && scope.getSnapshot().mode !== 'memory') {
          throw new Error('settings write was not accepted')
        }
      }

      /**
       * The scope's resolved section, but only once the mirror has actually
       * loaded it.
       *
       * WHY THIS GUARD EXISTS. A bound scope starts with `status: 'loading'` and
       * `value: undefined`, and `derive()` ignores snapshots that arrive before
       * the document does. So a listener can fire while the value is still
       * unknown, and a reader that folded that into `desktop`/`system` would
       * overwrite a correct value with a default.
       *
       * That is not hypothetical for the UI mode: the host half applies
       * `data-dsh-ui="vanilla"` before first paint, so the page IS in vanilla
       * while this scope is still loading. Treating "not loaded" as "desktop"
       * would flip the page back to the overlay for as long as the load took —
       * exactly the flash the head script exists to prevent.
       *
       * `unavailable` is equally non-authoritative: it means the namespace is not
       * registered host-side, about which this side has nothing to say.
       *
       * @returns the resolved section, or `undefined` when not yet known.
       */
      var loadedSection = function () {
        var snap = scope.getSnapshot()
        if (!snap || snap.status !== 'ready') return undefined
        var section = snap.value
        return section && typeof section === 'object' ? section : undefined
      }

      ctx.effect(function () {
        function syncNavigation() {
          const section = loadedSection()
          navigation.update(section ? { ...sessionNavigationSettings(section), ready: true } : { ready: false })
        }
        const unsubscribe = scope.subscribe(syncNavigation)
        syncNavigation()
        return unsubscribe
      }, 'desktop-appearance: session navigation preferences')

      /**
       * Read the persisted animation preference.
       *
       * Falls back to `system` when the document has not loaded, matching the
       * schema's own default, so the first render has a defined value.
       *
       * @returns `system`, `on`, or `off`.
       */
      var readAnimation = function () {
        var section = loadedSection()
        var value = section && typeof section.animation === 'string' ? section.animation : 'system'
        return value === 'on' || value === 'off' ? value : 'system'
      }

      /**
       * Read the persisted font-size override.
       *
       * Falls back to `null` when the document has not loaded or carries
       * nothing valid, so the first render shows the runtime's own size and the
       * application path stays the runtime's.
       *
       * @returns an out-of-bounds size (10, 11, 18), or `null` when the runtime owns the size.
       */
      var readFontSizeOverride = function () {
        var section = loadedSection()
        var value = section && typeof section.fontSizeOverride === 'number' ? section.fontSizeOverride : null
        return isFontSizeOverride(value) ? value : null
      }

      var store = createStore({
        theme: theme.getTheme(),
        fontSizeOverride: readFontSizeOverride(),
        animation: readAnimation(),
        colorScheme: colorScheme(loadedSection()?.colorScheme ?? document.documentElement.getAttribute(COLOR_SCHEME_ATTRIBUTE)),
        colorSchemeError: '',
        reasoningControl: reasoningControl(loadedSection()),
        reasoningControlError: '',
        ...composerSettings(loadedSection()),
        composerMaterialError: '',
        dialogMaterialError: '',
        popupMaterialError: '',
        ...backgroundSettings(loadedSection()),
        backgroundError: '',
        // The host half publishes the mode before first paint, so the attribute
        // is the more current of the two on a fresh load: it was read from the
        // same settings document, and it is what the page is actually showing.
        ui: document.documentElement.getAttribute(MODE_ATTRIBUTE) === VANILLA ? VANILLA : DESKTOP,
      })

      // Sync from the theme owner. `ThemeRuntime` has no subscription of its own
      // by design: continuous updates are documented to arrive only as this event.
      var sync = function (snapshot) {
        if (!snapshot) return
        store.update({ theme: snapshot })
        // Every emit ends with the app's presenter writing the snapshot's size
        // into the CSS variable — which would erase an active override. The
        // microtask runs after ALL handlers of this emit have returned, whoever
        // registered first, so the override lands after the presenter's write
        // instead of racing it. No task is queued when no override is active, so
        // a native-size page pays nothing here.
        if (isFontSizeOverride(store.getState().fontSizeOverride)) {
          Promise.resolve().then(assertFontSize)
        }
      }
      ctx.on('theme/change', sync)

      // Upstream canvas consumers read resolved CSS only when theme/change fires.
      // Publish a fresh snapshot for a palette change without writing ui-theme.
      ctx.effect(function () {
        var root = document.documentElement
        function signature() {
          return root.getAttribute(MODE_ATTRIBUTE) === VANILLA ? 'vanilla' : root.getAttribute(COLOR_SCHEME_ATTRIBUTE)
        }
        var previous = signature()
        var observer = new MutationObserver(function () {
          var next = signature()
          if (next === previous) return
          previous = next
          ctx.emit?.('theme/change', Object.assign({}, theme.getTheme()))
        })
        observer.observe(root, { attributes: true, attributeFilter: [MODE_ATTRIBUTE, COLOR_SCHEME_ATTRIBUTE] })
        return function () { observer.disconnect() }
      }, 'desktop-appearance: notify theme consumers')

      // Serialize writes; older acknowledgements must not replace a newer choice.
      var colorSchemeVersion = 0, colorSchemePending = false, colorSchemeDisposed = false
      var colorSchemeQueue = Promise.resolve()
      function syncColorScheme() {
        var section = loadedSection()
        if (colorSchemeDisposed || colorSchemePending || section === undefined) return
        var next = colorScheme(section.colorScheme)
        store.update({ colorScheme: next })
        applyColorScheme(next)
      }
      function setColorScheme(next) {
        if (colorSchemeDisposed || !COLOR_SCHEME_OPTIONS.some(function (option) { return option.id === next })) return
        var version = ++colorSchemeVersion
        colorSchemePending = true
        store.update({ colorScheme: next, colorSchemeError: '' })
        applyColorScheme(next)
        colorSchemeQueue = colorSchemeQueue.then(function () {
          if (!colorSchemeDisposed) return scope.set('colorScheme', next)
        }).then(checkSaved).catch(function () {
          if (!colorSchemeDisposed && version === colorSchemeVersion) store.update({ colorSchemeError: t('配色方案保存失败，请重试。') })
        }).finally(function () {
          if (colorSchemeDisposed || version !== colorSchemeVersion) return
          colorSchemePending = false
          syncColorScheme()
        })
        return colorSchemeQueue
      }
      applyColorScheme(store.getState().colorScheme)
      ctx.effect(function () {
        var off = scope.subscribe(syncColorScheme)
        syncColorScheme()
        return function () { colorSchemeDisposed = true; off() }
      }, 'desktop-appearance: color scheme preference')

      var reasoningVersion = 0, reasoningPending = false, reasoningDisposed = false
      var reasoningQueue = Promise.resolve()
      function setReasoningControl(next) {
        if (!REASONING_CONTROL_OPTIONS.some(function (option) { return option.id === next }) || reasoningDisposed) return
        var version = ++reasoningVersion
        reasoningPending = true
        store.update({ reasoningControl: next, reasoningControlError: '' })
        reasoningQueue = reasoningQueue.then(function () { return scope.set('reasoningControl', next) }).then(checkSaved).catch(function () {
          if (!reasoningDisposed && version === reasoningVersion) store.update({ reasoningControlError: t('推理控件设置保存失败，请重试。') })
        }).finally(function () {
          if (reasoningDisposed || version !== reasoningVersion) return
          reasoningPending = false
          store.update({ reasoningControl: reasoningControl(loadedSection()) })
        })
        return reasoningQueue
      }
      ctx.effect(function () {
        var off = scope.subscribe(function () {
          if (!reasoningPending && loadedSection() !== undefined) store.update({ reasoningControl: reasoningControl(loadedSection()) })
        })
        return function () { reasoningDisposed = true; off() }
      }, 'desktop-appearance: reasoning control preference')
      ctx.inject(['sessions', 'modelDirectories'], function (child) {
        child.effect(function () { return installReasoningMenu(store, child) }, 'desktop-appearance: inline reasoning panel')
      })

      // Keep each field's preview until its own save settles. Other settings
      // acknowledgements must not reset an active drag or a newer selection.
      var materialQueue = Promise.resolve()
      var materialDrafts = {}
      var materialVersions = {}
      var materialQueued = {}
      var materialDisposed = false
      function clearComposerSettings() {
        MATERIAL_SURFACES.forEach(function (surface) {
          document.documentElement.removeAttribute(surface.attribute)
          Object.values(surface.tuning).forEach(function (control) { document.body.style.removeProperty(control.variable) })
        })
      }
      function applyComposerSettings() {
        if (materialDisposed) return
        if (document.documentElement.getAttribute(MODE_ATTRIBUTE) === VANILLA) return
        store.update(Object.assign(composerSettings(loadedSection()), materialDrafts))
        var state = store.getState()
        MATERIAL_SURFACES.forEach(function (surface) {
          document.documentElement.setAttribute(surface.attribute, state[surface.field])
          Object.keys(surface.tuning).forEach(function (material) {
            var control = surface.tuning[material]
            var value = state[control.field]
            document.body.style.setProperty(control.variable, material === 'transparent' ? (100 - value) + '%' : String(value / 100))
          })
        })
      }
      function previewComposerSetting(field, value) {
        if (materialDisposed || !validComposerSetting(field, value)) return
        if (materialDrafts[field] !== value) {
          materialDrafts[field] = value
          materialVersions[field] = (materialVersions[field] || 0) + 1
        }
        store.update({ [materialSurface(field).field + 'Error']: '' })
        applyComposerSettings()
      }
      function saveComposerSetting(field, value) {
        if (materialDisposed || !validComposerSetting(field, value)) return
        previewComposerSetting(field, value)
        var version = materialVersions[field]
        if (materialQueued[field] === version) return materialQueue
        if (materialQueued[field] === undefined && loadedSection()?.[field] === value) {
          delete materialDrafts[field]
          applyComposerSettings()
          return Promise.resolve()
        }
        materialQueued[field] = version
        materialQueue = materialQueue.then(function () { return scope.set(field, value) }).then(checkSaved).catch(function () {
          if (!materialDisposed && materialVersions[field] === version) {
            var surface = materialSurface(field)
            store.update({ [surface.field + 'Error']: surface.error })
          }
        }).finally(function () {
          if (materialQueued[field] === version) delete materialQueued[field]
          if (materialVersions[field] === version) delete materialDrafts[field]
          applyComposerSettings()
        })
        return materialQueue
      }
      function setComposerMaterial(next) { return saveComposerSetting('composerMaterial', next) }
      function setDialogMaterial(next) { return saveComposerSetting('dialogMaterial', next) }
      function setPopupMaterial(next) { return saveComposerSetting('popupMaterial', next) }
      applyComposerSettings()
      ctx.effect(function () {
        var dispose = scope.subscribe(function () {
          var section = loadedSection()
          if (section !== undefined) applyComposerSettings()
        })
        return function () {
          materialDisposed = true
          dispose()
          clearComposerSettings()
        }
      }, 'desktop-appearance: composer material')

      var setAnimation = function (next) {
        if (next !== 'on' && next !== 'off' && next !== 'system') return
        // Apply before persisting so the UI responds immediately; the settings
        // subscription re-asserts the durable value afterwards.
        applyAnimation(next)
        store.update({ animation: next })
        // `set` takes the field name and its value, not a section object, and
        // returns a promise: a rejection is the host refusing the write, so it
        // must be caught rather than escaping as an unhandled rejection.
        try {
          var pending = scope.set('animation', next)
          if (pending && typeof pending.catch === 'function') {
            pending.then(checkSaved).catch(function (error) {
              ctx.logger?.warn?.(
                'desktop-appearance: could not persist animation preference: ' + String(error),
              )
            })
          }
        } catch (error) {
          ctx.logger?.warn?.(
            'desktop-appearance: could not persist animation preference: ' + String(error),
          )
        }
      }

      // Re-read when the document changes, so an edit made elsewhere is honoured.
      ctx.effect(function () {
        return scope.subscribe(function () {
          var next = readAnimation()
          applyAnimation(next)
          store.update({ animation: next })
          syncFontSize()
        })
      }, 'desktop-appearance: animation preference')

      // ---- the font size (10..18, with the runtime's 12..17 inside it) -----

      /**
       * The size the runtime currently holds, for writes that must hand the
       * variable back to the app.
       *
       * @returns the snapshot's size, or the schema default when none is numeric.
       */
      var nativeFontSize = function () {
        return readThemeFontSize(theme.getTheme())
      }

      /**
       * Re-apply an active override to the document.
       *
       * Idempotent and cheap: one CSS property, written with the value already
       * held in the store. A page in 原版 is skipped — there the app's own
       * presenter governs the variable, and an override is this plugin's
       * modification, which that mode must not show.
       */
      var assertFontSize = function () {
        var px = store.getState().fontSizeOverride
        if (!isFontSizeOverride(px)) return
        if (currentUiMode === VANILLA) return
        writeContentFontSize(px)
      }

      /**
       * Hand the variable back to the app by writing the runtime's own size.
       *
       * Used when an override is lifted: the presenter's value is what the page
       * would show had this plugin never written, so restoring it directly
       * leaves no overlay-owned value behind and no frame at the CSS fallback.
       */
      var withdrawFontSize = function () {
        writeContentFontSize(nativeFontSize())
      }

      /**
       * Converge the document with the persisted override.
       *
       * Runs on every settings event for this namespace. An override that
       * appeared (another window chose 10) is asserted; one that disappeared
       * (another window returned to the runtime's range) is withdrawn, because
       * nothing else will rewrite the variable — the theme runtime only
       * publishes on its own changes, which a pure document edit does not cause.
       */
      var syncFontSize = function () {
        var wanted = readFontSizeOverride()
        var previous = store.getState().fontSizeOverride
        if (previous !== wanted) store.update({ fontSizeOverride: wanted })
        if (isFontSizeOverride(wanted)) assertFontSize()
        else if (currentUiMode !== VANILLA && isFontSizeOverride(previous)) withdrawFontSize()
      }

      /**
       * Persist one override field write, or its removal.
       *
       * `set` and `unset` take a field name and return a promise: a rejection is
       * the host refusing the write, so it must be caught rather than escaping
       * as an unhandled rejection. The page keeps the applied value either way —
       * the next settings event re-asserts the durable one.
       *
       * @param px - the override to store, or `null` to remove the field.
       */
      var persistFontSize = function (px) {
        try {
          var pending = px === null ? scope.unset('fontSizeOverride') : scope.set('fontSizeOverride', px)
          if (pending && typeof pending.catch === 'function') {
            pending.then(checkSaved).catch(function (error) {
              ctx.logger?.warn?.('desktop-appearance: could not persist font size: ' + String(error))
            })
          }
        } catch (error) {
          ctx.logger?.warn?.('desktop-appearance: could not persist font size: ' + String(error))
        }
      }

      /**
       * The select's write path.
       *
       * Inside the runtime's bounds the value goes to `theme.setFontSize`, which
       * persists it in `ui-theme` and publishes — the native path, with the
       * presenter applying it. Any override is cleared BEFORE that call: the
       * publish runs this plugin's `theme/change` handler, which must already
       * see the override gone or its microtask would restore the old value.
       *
       * Legacy runtimes reject 10, 11, and 18, so those use a desktop override.
       * Role-based runtimes accept the entire selector range through the text role.
       *
       * @param px - the chosen size.
       */
      var setFontSize = function (px) {
        if (!Number.isInteger(px) || px < FONT_MIN || px > FONT_MAX) return
        var snapshot = theme.getTheme()
        var roleBased = snapshot && snapshot.fontSizes
        if (isFontSizeOverride(px) && !roleBased) {
          store.update({ fontSizeOverride: px })
          writeContentFontSize(px)
          persistFontSize(px)
          return
        }
        writeNativeFontSize(roleBased ? 'text' : null, px)
      }

      // The native stepper owns each role's bounds. A code or terminal edit
      // must leave an existing desktop text-size override alone.
      function writeNativeFontSize(role, px) {
        if ((role === null || role === 'text') && store.getState().fontSizeOverride !== null) {
          store.update({ fontSizeOverride: null })
          // Choosing the runtime's existing size emits no change event.
          withdrawFontSize()
          persistFontSize(null)
        }
        if (role !== null) theme.setFontSize(role, px)
        else theme.setFontSize(px)
      }

      // ---- the UI mode (原版 switch) --------------------------------------

      var backgroundDisposed = false
      var backgroundImageApplied
      var backgroundObjectUrl = ''
      var backgroundRequest = 0
      function clearBackground() {
        backgroundRequest++
        backgroundImageApplied = undefined
        if (backgroundObjectUrl) URL.revokeObjectURL(backgroundObjectUrl)
        backgroundObjectUrl = ''
        store.update({ backgroundPreview: '' })
        BACKGROUND_REGIONS.forEach(function (region) {
          BACKGROUND_TARGETS[region[0]].forEach(function (target) {
            document.documentElement.removeAttribute('data-dsh-background-' + target)
            document.body.style.removeProperty('--dsh-background-' + target + '-opacity')
          })
        })
        document.body.style.removeProperty('--dsh-background-image-opacity')
        document.body.style.removeProperty('--dsh-background-navigation-opacity')
        document.body.style.removeProperty('--dsh-background-blur')
        document.documentElement.removeAttribute('data-dsh-background-blur')
        document.body.style.removeProperty('--dsh-background-image')
      }
      function applyBackground() {
        if (backgroundDisposed || document.documentElement.getAttribute(MODE_ATTRIBUTE) === VANILLA) return
        var state = store.getState()
        var root = document.documentElement
        if (backgroundImageApplied !== state.backgroundImage) {
          backgroundImageApplied = state.backgroundImage
          var request = ++backgroundRequest
          if (!state.backgroundImage) {
            if (backgroundObjectUrl) URL.revokeObjectURL(backgroundObjectUrl)
            backgroundObjectUrl = ''
            document.body.style.setProperty('--dsh-background-image', 'none')
            store.update({ backgroundPreview: '' })
          } else {
            // Chromium rejects very large custom-property values. Persist the
            // portable data URL, but paint using a short, per-page blob URL.
            var candidate = ''
            var source = state.backgroundImage
            Promise.resolve().then(async function () {
              if (backgroundDisposed || request !== backgroundRequest) return
              var display = await imageDisplayBlob(imageDataBlob(source), 2560, 4 * 1024 * 1024)
              if (backgroundDisposed || request !== backgroundRequest) return
              candidate = URL.createObjectURL(display)
              var probe = new Image()
              probe.src = candidate
              return probe.decode()
            }).then(function () {
              if (!candidate) return
              if (backgroundDisposed || request !== backgroundRequest) { URL.revokeObjectURL(candidate); return }
              var previous = backgroundObjectUrl
              backgroundObjectUrl = candidate
              document.body.style.setProperty('--dsh-background-image', 'url(' + JSON.stringify(candidate) + ')')
              if (previous) URL.revokeObjectURL(previous)
              store.update({ backgroundPreview: candidate })
              applyBackground()
            }).catch(function () {
              if (candidate) URL.revokeObjectURL(candidate)
              if (!backgroundDisposed && request === backgroundRequest) {
                store.update({ backgroundError: t('背景图片加载失败，请重新选择图片。') })
              }
            })
          }
        }
        document.body.style.setProperty('--dsh-background-image-opacity', String(1 - state.backgroundTransparency / 100))
        document.body.style.setProperty('--dsh-background-navigation-opacity', String(1 - state.backgroundNavigationSurfaceTransparency / 100))
        document.body.style.setProperty('--dsh-background-blur', (state.backgroundBlur * 0.4) + 'px')
        if (backgroundObjectUrl && state.backgroundImage && state.backgroundBlur > 0) root.setAttribute('data-dsh-background-blur', '')
        else root.removeAttribute('data-dsh-background-blur')
        BACKGROUND_REGIONS.forEach(function (region) {
          var field = 'background' + region[0]
          BACKGROUND_TARGETS[region[0]].forEach(function (target) {
            var attr = 'data-dsh-background-' + target
            if (backgroundObjectUrl && state.backgroundImage && state[field]) root.setAttribute(attr, '')
            else root.removeAttribute(attr)
          })
          if (region[0] !== 'Navigation') {
            var opacity = 1 - state[field + 'SurfaceTransparency'] / 100
            document.body.style.setProperty('--dsh-background-' + region[0].toLowerCase() + '-opacity', String(opacity))
          }
        })
      }
      function previewBackground(field, value) {
        store.update({ [field]: value, backgroundError: '' })
        applyBackground()
      }
      var backgroundQueue = Promise.resolve()
      var backgroundPending = 0
      function saveBackground(field, value) {
        previewBackground(field, value)
        if (!backgroundPending && loadedSection()?.[field] === value) return Promise.resolve()
        backgroundPending++
        backgroundQueue = backgroundQueue.then(function () { return scope.set(field, value) }).then(checkSaved).catch(function () {
          store.update({ backgroundError: t('背景设置保存失败，请重试。') })
        }).finally(function () {
          backgroundPending--
          if (!backgroundPending) {
            store.update(backgroundSettings(loadedSection()))
            applyBackground()
          }
        })
        return backgroundQueue
      }
      applyBackground()
      ctx.effect(function () {
        var dispose = scope.subscribe(function () {
          if (loadedSection() === undefined || backgroundPending) return
          store.update(backgroundSettings(loadedSection()))
          applyBackground()
        })
        return function () {
          backgroundDisposed = true
          dispose()
          clearBackground()
        }
      }, 'desktop-appearance: background preference')

      var Section = createSection({
        store: store,
        slots: ctx.slots,
        setRoleFontSize: writeNativeFontSize,
        setFontFamily: (role, value) => theme.setFontFamily(role, value),
        setTheme: function (id) {
          theme.setTheme(id)
        },
        setFontSize: setFontSize,
        setAnimation: setAnimation,
        setReasoningControl: setReasoningControl,
        setColorScheme: setColorScheme,
        setComposerMaterial: setComposerMaterial,
        setDialogMaterial: setDialogMaterial,
        setPopupMaterial: setPopupMaterial,
        previewComposerSetting: previewComposerSetting,
        saveComposerSetting: saveComposerSetting,
        previewBackground: previewBackground,
        saveBackground: saveBackground,
        backgroundError: function (message) { store.update({ backgroundError: message }) },
      })

      /**
       * Read the persisted UI mode.
       *
       * Fails closed to `desktop` only when the document says nothing either —
       * see {@link loadedSection} for why an unloaded scope must not be read as a
       * value. This reader is only used for persisted-value changes, where the
       * scope is by definition loaded.
       *
       * @returns `desktop` or `vanilla`.
       */
      var readUi = function () {
        var section = loadedSection()
        return section && section.ui === VANILLA ? VANILLA : DESKTOP
      }

      /**
       * The mode currently in effect.
       *
       * Held so {@link syncSectionVisibility} can read it when the settings slot
       * is declared, which can happen before or after the mode is first applied.
       *
       * @type {string}
       */
      var currentUiMode = DESKTOP

      /**
       * Register or withdraw the 外观 section to match the current mode.
       *
       * A hoisted DECLARATION rather than a `var` assignment, because
       * {@link adoptUi} calls it and may run before this point in the body: the
       * early return covers exactly that window, and the slot-injection callback
       * finishes the job once the slot exists.
       */
      function syncSectionVisibility() {
        if (sectionSlotReady !== true) return
        if (currentUiMode === VANILLA) unmountSection()
        else mountSection()
      }

      /**
       * Put one mode into effect everywhere it matters.
       *
       * The attribute is the whole mechanism for the page's appearance: the
       * stylesheet stops matching and the DOM tier cleans up after itself. The
       * event then tells the two listeners that cannot see this plugin's state —
       * the title bar's menu label, and the DOM tier's pass — so neither has to
       * poll for it. The settings section is this plugin's own surface, so it is
       * handled here rather than through the event.
       *
       * @param mode - the mode to apply.
       */
      var adoptUi = function (mode) {
        var applied = applyUiMode(mode)
        var previous = currentUiMode
        currentUiMode = applied
        var state = store.getState()
        applyColorScheme(state.colorScheme)
        applyAnimation(state.animation)
        if (applied === VANILLA) {
          if (previous === DESKTOP && state.ui !== VANILLA && isFontSizeOverride(state.fontSizeOverride)) withdrawFontSize()
          clearComposerSettings()
          clearBackground()
        } else {
          assertFontSize()
          if (previous === VANILLA) {
            applyComposerSettings()
            applyBackground()
          }
        }
        syncSectionVisibility()
        announceUiMode(applied)
        return applied
      }

      /**
       * Switch modes on the user's request, persisting the choice.
       *
       * Applied BEFORE the write, so the page responds at once and does not wait
       * on a round trip to the host. It is deliberately not reverted on failure:
       * the settings subscription re-asserts the durable value, so a rejected
       * write corrects the page by itself — the same shape the animation
       * preference uses.
       *
       * @param next - the requested mode.
       */
      var uiWrite = 0, uiPending = false
      var setUi = function (next) {
        if (next !== DESKTOP && next !== VANILLA) return
        var version = ++uiWrite
        uiPending = true
        var applied = adoptUi(next)
        store.update({ ui: applied })
        try {
          var pending = scope.set('ui', applied)
          Promise.resolve(pending).then(checkSaved).catch(function (error) {
            ctx.logger?.warn?.('desktop-appearance: could not persist ui mode: ' + String(error))
          }).finally(function () {
            if (version === uiWrite) uiPending = false
          })
        } catch (error) {
          if (version === uiWrite) uiPending = false
          ctx.logger?.warn?.('desktop-appearance: could not persist ui mode: ' + String(error))
        }
      }

      // The title bar's 更多 menu asks for a mode; persisting and applying it is
      // this plugin's job, because it owns the settings scope.
      ctx.effect(function () {
        var onRequest = function (event) {
          var detail = event && event.detail ? event.detail : {}
          setUi(detail.mode)
        }
        document.addEventListener(REQUEST_EVENT, onRequest)
        return function () {
          document.removeEventListener(REQUEST_EVENT, onRequest)
        }
      }, 'desktop-appearance: ui mode requests')

      // Re-read when the document changes, so an edit made elsewhere — or a
      // change made while another window was open — is honoured.
      ctx.effect(function () {
        return scope.subscribe(function () {
          // An unloaded scope reports no value, and must not be read as
          // "desktop": on a page the host pre-seeded with vanilla that would
          // switch the overlay back on. See {@link loadedSection}.
          // A pending write can first publish the previous snapshot. Avoid
          // tearing down and remounting every UI contribution for that echo.
          if (uiPending || loadedSection() === undefined) return
          var next = readUi()
          if (store.getState().ui === next) return
          adoptUi(next)
          store.update({ ui: next })
        })
      }, 'desktop-appearance: ui mode preference')

      // Apply the persisted values at startup, before the user opens settings.
      // The mode attribute may already be set by the host half's head script;
      // re-asserting it here is what makes the two halves agree when the client
      // plugin loads into a page the host did not pre-seed.
      adoptUi(store.getState().ui)
      // The presenter's first apply may land after this module (load order is
      // the loader's, not ours) and would write the runtime's size over an
      // active override. One microtask after every module has evaluated puts
      // the override back; a no-op when none is active.
      Promise.resolve().then(assertFontSize)

      /**
       * The live registration for the 外观 section, or `null` when withdrawn.
       *
       * @type {undefined | (() => void) | null}
       */
      var sectionEntry = null
      var soundEntry = null
      var navigationEntry = null
      var SoundSection = createSoundSection(scope)
      var SessionNavigationSection = createSessionNavigationSection(scope, navigation, checkSaved)

      /**
       * Whether the `settings.section` slot has been declared yet.
       *
       * Registration is deferred until it has. Registering early is inert rather
       * than harmful — an undeclared slot keeps its entries without rendering
       * them — but waiting keeps one code path (`the slot exists`) instead of two.
       */
      var sectionSlotReady = false

      /**
       * Register the 外观 section.
       *
       * WHY THIS IS WITHDRAWN IN 原版. The section is this app's own addition to
       * the settings navigation, so leaving it in place would mean 原版 still
       * shows a project modification. It would also be actively confusing: the
       * theme and font-size rows return to 通用设置 the moment section 8 of the
       * stylesheet stops hiding them, and the animation control would govern
       * transitions that are no longer applied.
       *
       * Withdrawing is safe for the settings shell: it resolves the active
       * section as `rows.find(id) ?? rows[0]`, so a section that disappears while
       * it is open falls back to the first one rather than rendering blank.
       */
      function mountSection() {
        if (sectionSlotReady !== true || sectionEntry !== null) return
        sectionEntry = ctx.slots.register(
          {
            name: 'settings.section',
            id: 'appearance',
            locale: 'settings.theme',
            // After General (0), before the sections that follow it, so the list
            // reads general → appearance → models → plugins.
            order: 5,
            label: function () {
              return t('外观')
            },
            children: {},
          },
          Section,
        )
        soundEntry = ctx.slots.register({ name: 'settings.section', id: 'sound-notifications', order: 5.5,
          label: function () { return t('声音提醒') }, children: {} }, SoundSection)
        navigationEntry = ctx.slots.register({ name: 'settings.section', id: 'session-navigation', order: 5.75,
          label: function () { return t('会话导航') }, children: {} }, SessionNavigationSection)
      }

      /**
       * Withdraw the 外观 section.
       *
       * Safe to call when it is not registered, so callers need no state check of
       * their own.
       */
      function unmountSection() {
        if (navigationEntry) { navigationEntry(); navigationEntry = null }
        if (soundEntry) { soundEntry(); soundEntry = null }
        if (sectionEntry === null) return
        var dispose = sectionEntry
        sectionEntry = null
        try {
          dispose()
        } catch (error) {
          ctx.logger?.warn?.(t('desktop-appearance: could not withdraw the 外观 section: ') + String(error))
        }
      }

      ctx.slots.inject('settings.section', function () {
        sectionSlotReady = true
        syncSectionVisibility()
        // The plugin's own teardown: the slot fiber disposes this on unload.
        return function () {
          sectionSlotReady = false
          unmountSection()
        }
      })
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
