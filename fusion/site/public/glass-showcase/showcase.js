/* A throwaway comparison of Helix glass, liquid glass, and their parts, for the
   owner to choose between. Each side is the site's sandbox frame, sent a scene
   and a stylesheet of token overrides, so nothing here is library API. */

const LIT_EDGE = `inset 0 1px 0 0 light-dark(var(--_helix-neutral-0), color-mix(in oklab, var(--_helix-neutral-0) 22%, transparent)),
  inset 0 0 0 1px light-dark(color-mix(in oklab, var(--_helix-neutral-0) 45%, transparent), color-mix(in oklab, var(--_helix-neutral-0) 8%, transparent)),
  inset 0 -1px 0 0 light-dark(color-mix(in oklab, var(--_helix-neutral-0) 30%, transparent), color-mix(in oklab, var(--_helix-neutral-0) 5%, transparent))`
const PRESSED_EDGE = `inset 0 1px 0 0 light-dark(var(--_helix-neutral-0), color-mix(in oklab, var(--_helix-neutral-0) 45%, transparent)),
  inset 0 0 0 1px light-dark(color-mix(in oklab, var(--_helix-neutral-0) 80%, transparent), color-mix(in oklab, var(--_helix-neutral-0) 24%, transparent))`

/** What liquid turns on, and what every other material starts without. */
const LIQUID = { pointer: true, press: true, rim: true }

const MARKERS = [
  ['Van 1, on time', 30.2747, -97.7404, 'success'],
  ['Van 2, on time', 30.2672, -97.7431, 'success'],
  ['Van 3, late', 30.2601, -97.7385, 'warning'],
  ['Van 4, on time', 30.2652, -97.7302, 'success'],
  ['Van 5, late', 30.2711, -97.7516, 'warning'],
]

/** The scene, written with the side's material on every surface that takes glass. */
const scene = (material, ground, id, overlays) => {
  const m = material === 'solid' ? '' : `material="${material === 'liquid' ? 'glass' : material}"`
  const canvas =
    ground === 'map'
      ? `<helix-map ${m} credit-placement="bottom-end" data-preview-map fill label="Delivery vans in downtown Austin">
          <div data-preview-map-canvas></div>
          ${MARKERS.map(([label, lat, lng, tone]) => `<helix-map-marker ${m} label="${label}" lat="${lat}" lng="${lng}" tone="${tone}"></helix-map-marker>`).join('')}
          <helix-text slot="attribution">© OpenStreetMap contributors</helix-text>
        </helix-map>`
      : `<div class="ground ground-${ground}"></div>`
  return `
<div class="${material === 'liquid' ? 'liquid ' : ''}app" data-overlays="${overlays}" ${material === 'liquid' ? 'data-glass="liquid"' : ''}>
  <helix-app-header ${m} sticky>
    <span class="brand" slot="start">Fleet</span>
    <helix-navigation label="Sections">
      <a aria-current="page" href="#map">Map</a><a href="#vans">Vans</a><a href="#reports">Reports</a>
    </helix-navigation>
    <helix-icon-button ${m} id="${id}-settings" label="Settings" slot="end"><helix-icon name="gear"></helix-icon></helix-icon-button>
  </helix-app-header>
  <helix-tooltip content="Settings" for="${id}-settings" id="${id}-settings-tip"></helix-tooltip>

  <helix-stage class="stage" presentation="auto">
    <div class="canvas">
      ${canvas}
      <helix-card ${m} class="card" separation="elevated">
        <helix-text as="h3" scale="subheading" slot="header">Van 3</helix-text>
        <helix-text as="p">Running 12 minutes late on Congress Avenue.</helix-text>
      </helix-card>
    </div>

    <helix-stage-panel ${m} label="Fleet" slot="top-start">
      <helix-text as="h2" scale="title">Downtown deliveries</helix-text>
      <helix-text scale="caption">5 vans on the road</helix-text>
    </helix-stage-panel>

    <helix-stage-panel ${m} label="Tools" slot="top">
      <helix-toolbar label="Tools">
        <helix-icon-button ${m} id="${id}-pan" label="Pan" raised><helix-icon name="hand-palm"></helix-icon></helix-icon-button>
        <helix-menu ${m} id="${id}-menu" label="Sort vans">
          <helix-icon-button ${m} label="Sort" raised slot="trigger"><helix-icon name="funnel-simple"></helix-icon></helix-icon-button>
          <helix-menu-item value="late">Late first</helix-menu-item>
          <helix-menu-item value="near">Nearest first</helix-menu-item>
          <helix-menu-item value="name">By name</helix-menu-item>
        </helix-menu>
        <helix-popover ${m} id="${id}-popover" label="Traffic">
          <helix-icon-button ${m} label="Traffic" raised slot="trigger"><helix-icon name="info"></helix-icon></helix-icon-button>
          <helix-text as="p">Heavy traffic on I-35 until 10:30.</helix-text>
        </helix-popover>
        <helix-icon-button ${m} command="--show" commandfor="${id}-dialog" label="Assign a van" raised><helix-icon name="plus"></helix-icon></helix-icon-button>
        <helix-icon-button ${m} command="--show" commandfor="${id}-drawer" label="Van details" raised><helix-icon name="sidebar-simple"></helix-icon></helix-icon-button>
      </helix-toolbar>
    </helix-stage-panel>
    <helix-tooltip content="Pan the map" for="${id}-pan" id="${id}-pan-tip"></helix-tooltip>

    <helix-stage-panel ${m} label="Layers" slot="start">
      <div class="layers">
        <helix-toggle-group default-value="week" label="Range">
          <helix-toggle value="day">Day</helix-toggle>
          <helix-toggle value="week">Week</helix-toggle>
          <helix-toggle value="month">Month</helix-toggle>
        </helix-toggle-group>
        <helix-checkbox checked>Roads</helix-checkbox>
        <helix-checkbox checked>Traffic</helix-checkbox>
        <helix-checkbox>Buildings</helix-checkbox>
        <helix-checkbox>Depots</helix-checkbox>
      </div>
    </helix-stage-panel>

    <helix-stage-panel ${m} label="Status" slot="bottom">
      <helix-text scale="caption">Updated at 9:41</helix-text>
    </helix-stage-panel>
  </helix-stage>

  <helix-dialog ${m} id="${id}-dialog" label="Assign a van">
    <helix-text as="h2" slot="header">Assign a van</helix-text>
    <helix-text>Van 2 is the nearest free van, 4 minutes away.</helix-text>
    <helix-button-group label="Dialog actions" layout="spaced" slot="footer">
      <helix-button command="--close" commandfor="${id}-dialog">Cancel</helix-button>
      <helix-button command="--close" commandfor="${id}-dialog" emphasis="solid" tone="primary">Assign</helix-button>
    </helix-button-group>
  </helix-dialog>

  <helix-drawer ${m} dismissible id="${id}-drawer" label="Van 3" placement="end">
    <helix-text as="h2" slot="header">Van 3</helix-text>
    <helix-text>Driver: Sam Ortiz. Next stop: 410 Congress Avenue.</helix-text>
  </helix-drawer>
</div>
<script type="module">
  /* Opens the overlays the showcase asked for, once they are defined and
     placed: a menu with a popover and two tooltips, a dialog, or a drawer. */
  const which = document.querySelector('[data-overlays]')?.dataset.overlays
  const open = (suffix) => {
    const node = document.getElementById('${id}-' + suffix)
    if (node) node.open = true
  }
  await Promise.all(['helix-menu', 'helix-popover', 'helix-dialog', 'helix-drawer', 'helix-tooltip'].map((tag) => customElements.whenDefined(tag)))
  await new Promise((done) => setTimeout(done, 700))
  if (which === 'menus') {
    open('popover')
    open('settings-tip')
    open('pan-tip')
    open('menu')
  } else if (which === 'dialog') {
    open('dialog')
  } else if (which === 'drawer') {
    open('drawer')
  }
</script>`
}

/** The scene's own layout and grounds, the same on both sides. */
const SCENE_CSS = `
  html, body { margin: 0; }
  [data-preview-root] { padding: 0 !important; }
  .app { display: grid; grid-template-rows: auto 1fr; block-size: 100dvh; }
  .brand { font-weight: 700; }
  .stage { --stage-block-size: 100%; min-block-size: 0; }
  .canvas { position: relative; block-size: 100%; }
  .ground { position: absolute; inset: 0; }
  .ground-photo { background: url(/media/scale/ocean-sun.jpg) center / cover; }
  .ground-busy { background: url(/glass-showcase/busy.png) center / cover; }
  .ground-stripes { background: repeating-linear-gradient(135deg, #1f6feb 0 14px, #f2cc60 14px 28px, #e5534b 28px 42px, #fff 42px 56px); }
  .ground-plain { background: var(--helix-color-background); }
  .card { position: absolute; inset-block-end: 56px; inset-inline-end: 16px; max-inline-size: 15rem; z-index: 1; }
  .layers { display: grid; gap: 8px; justify-items: start; }
`

/** The token overrides for one side's settings. */
const tokens = (s, reduce) => {
  const blur = s.blur === 'half' ? ['4px', '8px', '16px'] : ['8px', '16px', '32px']
  const saturate = s.tuning === 'before' ? '1.8' : '1.25'
  const lift = s.tuning === 'before' ? '' : ' brightness(var(--_helix-material-luminosity))'
  const lines = [
    `--helix-material-blur-sm: ${blur[0]}`,
    `--helix-material-blur-md: ${blur[1]}`,
    `--helix-material-blur-lg: ${blur[2]}`,
  ]
  if (s.material === 'liquid') {
    lines.push(
      `--helix-material-backdrop: blur(var(--helix-material-blur-sm)) saturate(${saturate})${lift}`,
    )
  }
  lines.push(
    ...(s.rim
      ? [
          `--helix-material-rim: blur(2px) saturate(${saturate}) brightness(1.06)`,
          '--helix-material-rim-width: var(--helix-space-sm)',
          '--helix-material-rim-color: light-dark(color-mix(in oklab, var(--_helix-neutral-0) 30%, transparent), color-mix(in oklab, var(--_helix-neutral-0) 6%, transparent))',
          `--helix-material-highlight: ${LIT_EDGE}`,
        ]
      : [
          '--helix-material-rim: none',
          '--helix-material-rim-width: 0px',
          '--helix-material-rim-color: transparent',
          '--helix-material-highlight: inset 0 0 0 0 transparent',
        ]),
    ...(s.press
      ? [
          `--helix-material-press-highlight: ${PRESSED_EDGE}`,
          '--helix-material-press-scale: 1.06',
          '--helix-material-thumb-through: 28%',
          `--helix-material-thumb-backdrop: blur(2px) saturate(${saturate})${lift}`,
        ]
      : [
          '--helix-material-press-highlight: inset 0 0 0 0 transparent',
          '--helix-material-press-scale: 1',
          '--helix-material-thumb-through: 0%',
          '--helix-material-thumb-backdrop: none',
        ]),
    s.pointer
      ? '--helix-material-rim-light: light-dark(color-mix(in oklab, var(--_helix-neutral-0) 90%, transparent), color-mix(in oklab, var(--_helix-neutral-0) 45%, transparent))'
      : '--helix-material-rim-light: transparent',
  )
  if (reduce) {
    lines.push(
      '--helix-material-backdrop: none',
      '--helix-material-blur-sm: 0px',
      '--helix-material-blur-md: 0px',
      '--helix-material-blur-lg: 0px',
      '--helix-material-highlight: inset 0 0 0 0 transparent',
      '--helix-material-panel: var(--helix-color-surface-overlay)',
      '--helix-material-press-highlight: inset 0 0 0 0 transparent',
      '--helix-material-rim: none',
      '--helix-material-rim-light: transparent',
      '--helix-material-rim-width: 0px',
      '--helix-material-thumb-backdrop: none',
      '--helix-material-thumb-through: 0%',
      '--helix-material-translucent: var(--helix-color-surface-overlay)',
      '--helix-material-translucent-strong: var(--helix-color-surface-overlay)',
    )
  }
  /* On the root and on the liquid wrapper, which the base layer's liquid
     recipe sets its own values on. */
  return `:root, .app[data-glass] { ${lines.join(';\n')}; }`
}

const summary = (s, reduce) =>
  [
    s.material[0].toUpperCase() + s.material.slice(1),
    s.rim ? 'rim on' : 'rim off',
    s.material === 'liquid' ? (s.tuning === 'before' ? 'before A' : 'after A') : null,
    s.press ? 'press on' : 'press off',
    s.pointer ? (s.rim ? 'pointer on' : 'pointer on, needs the rim') : 'pointer off',
    s.blur === 'half' ? 'half blur' : 'theme blur',
    s.mode,
    reduce ? 'reduced transparency' : null,
  ]
    .filter(Boolean)
    .join(' · ')

const state = {
  ground: 'map',
  overlays: 'menus',
  reduce: false,
  sides: {
    left: {
      blur: 'default',
      material: 'glass',
      mode: 'light',
      pointer: false,
      press: false,
      rim: false,
      tuning: 'after',
    },
    right: {
      blur: 'default',
      material: 'liquid',
      mode: 'light',
      pointer: true,
      press: true,
      rim: true,
      tuning: 'after',
    },
  },
}

const main = document.getElementById('main')
const sides = {}

const render = (name, sourceToo) => {
  const side = sides[name]
  if (!side?.ready) {
    return
  }
  const s = state.sides[name]
  if (sourceToo || side.source === undefined) {
    side.source = scene(s.material, state.ground, name, state.overlays)
  }
  side.frame.contentWindow.postMessage(
    {
      colorMode: s.mode,
      direction: 'ltr',
      layout: 'fullscreen',
      source: side.source,
      styles: SCENE_CSS + tokens(s, state.reduce),
      type: 'helix-preview-render',
    },
    '*',
  )
  side.summary.textContent = summary(s, state.reduce)
}

for (const name of ['left', 'right']) {
  const node = document.getElementById('side').content.firstElementChild.cloneNode(true)
  node.dataset.side = name
  node.querySelector('.tag').textContent = name === 'left' ? 'Left' : 'Right'
  const frame = node.querySelector('iframe')
  sides[name] = { frame, ready: false, source: undefined, summary: node.querySelector('.summary') }
  const s = state.sides[name]
  for (const control of node.querySelectorAll('[data-key]')) {
    const key = control.dataset.key
    if (control.type === 'checkbox') {
      control.checked = s[key]
    } else {
      control.value = s[key]
    }
    control.addEventListener('change', () => {
      s[key] = control.type === 'checkbox' ? control.checked : control.value
      if (key === 'material') {
        /* Liquid turns its parts on; any other material starts them off,
           and each can be flipped after. */
        const on = control.value === 'liquid'
        for (const part of Object.keys(LIQUID)) {
          s[part] = on
          node.querySelector(`[data-key="${part}"]`).checked = on
        }
      }
      render(name, key === 'material')
    })
  }
  main.append(node)
}

window.addEventListener('message', (event) => {
  for (const [name, side] of Object.entries(sides)) {
    if (event.source === side.frame.contentWindow && event.data?.type === 'helix-preview-ready') {
      side.ready = true
      render(name, true)
    }
  }
})

for (const input of document.querySelectorAll('input[name="ground"]')) {
  input.addEventListener('change', () => {
    state.ground = input.value
    render('left', true)
    render('right', true)
  })
}
for (const input of document.querySelectorAll('input[name="view"]')) {
  input.addEventListener('change', () => main.classList.toggle('single', input.value === 'single'))
}
for (const input of document.querySelectorAll('input[name="overlays"]')) {
  input.addEventListener('change', () => {
    state.overlays = input.value
    render('left', true)
    render('right', true)
  })
}
document.getElementById('rt').addEventListener('change', (event) => {
  state.reduce = event.target.checked
  render('left')
  render('right')
})
