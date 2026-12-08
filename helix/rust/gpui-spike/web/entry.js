// The web half of the comparison: the same families the GPUI gallery draws,
// from the built `@fusion.dev/helix` in the checkout `bun build` runs from.
import '@fusion.dev/helix/button'
import '@fusion.dev/helix/icon-button'
import '@fusion.dev/helix/badge'
import '@fusion.dev/helix/tag'
import '@fusion.dev/helix/card'
import '@fusion.dev/helix/divider'

const params = new URLSearchParams(location.search)
const bench = Number(params.get('bench') ?? 0)
if (params.get('mode')) {
  document.documentElement.dataset.colorMode = params.get('mode')
}

const tones = ['neutral', 'primary', 'accent', 'danger']
const emphases = ['solid', 'outlined', 'subtle', 'ghost']

if (bench > 0) {
  document.querySelector('#gallery').remove()
  const grid = document.querySelector('#bench')
  let html = ''
  for (let i = 0; i < bench; i++) {
    html += `<helix-button tone="${tones[i % 4]}" emphasis="${emphases[i % 4]}">Button</helix-button>`
    html += `<helix-badge value="8">Mail</helix-badge><helix-tag>Tag</helix-tag>`
  }
  grid.innerHTML = html
  // Each frame changes the grid's width by a pixel, so every element is laid
  // out and painted again, as a GPUI frame draws every element again.
  const frames = []
  const tick = (now) => {
    frames.push(now)
    grid.style.width = frames.length % 2 ? '1150px' : '1151px'
    if (frames.length === 60 + 601) {
      const intervals = frames
        .slice(60)
        .slice(1)
        .map((t, i) => t - frames[60 + i])
      const sorted = [...intervals].sort((a, b) => a - b)
      const at = (share) => sorted[Math.floor((sorted.length - 1) * share)]
      const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length
      window.result = {
        elements: bench * 3,
        max: sorted.at(-1),
        mean,
        p50: at(0.5),
        p95: at(0.95),
        p99: at(0.99),
      }
      return
    }
    requestAnimationFrame(tick)
  }
  customElements.whenDefined('helix-button').then(() => requestAnimationFrame(tick))
} else {
  const buttons = document.querySelector('#buttons')
  for (const emphasis of emphases) {
    const row = document.createElement('div')
    row.className = 'row'
    for (const tone of tones) {
      const name = (word) => word[0].toUpperCase() + word.slice(1)
      row.insertAdjacentHTML(
        'beforeend',
        `<helix-button emphasis="${emphasis}" tone="${tone}">${name(emphasis)} ${name(tone)}</helix-button>`,
      )
    }
    buttons.append(row)
  }
  const tags = document.querySelector('#tags')
  for (const emphasis of [null, 'solid', 'outlined']) {
    const row = document.createElement('div')
    row.className = 'row'
    for (const [tone, name] of [
      [null, 'Neutral'],
      ['primary', 'Primary'],
      ['accent', 'Accent'],
      ['success', 'Success'],
      ['warning', 'Warning'],
      ['danger', 'Danger'],
    ]) {
      row.insertAdjacentHTML(
        'beforeend',
        `<helix-tag${tone ? ` tone="${tone}"` : ''}${emphasis ? ` emphasis="${emphasis}"` : ''}>${name}</helix-tag>`,
      )
    }
    tags.append(row)
  }
}
