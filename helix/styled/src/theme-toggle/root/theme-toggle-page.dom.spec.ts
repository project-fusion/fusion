import '@fusion.dev/helix-testing/dom/register'
import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

/**
 * The mode a page chooses holds against a stylesheet that loads after Helix's.
 *
 * `npm create vite` writes one that sets `color-scheme: light dark` on `:root`,
 * and it is imported after `helix.css`. At equal weight it won, so Theme Toggle
 * wrote its attribute and the page stayed white.
 */
beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/* happy-dom loads no stylesheet and resolves no `light-dark()`. */
const run = hasLayout() ? test : (): void => {}

const LIGHT = 'rgb(1, 1, 1)'
const DARK = 'rgb(2, 2, 2)'

const root = document.documentElement
let later: HTMLStyleElement | undefined

/** Adds a page's own stylesheet, after every other one. */
const load = (css: string): void => {
  later = document.createElement('style')
  later.textContent = css
  document.head.append(later)
}

/** The half of a `light-dark()` pair an element draws. */
const drawn = (element: Element): string => {
  const probe = document.createElement('i')
  probe.style.color = `light-dark(${LIGHT}, ${DARK})`
  element.append(probe)
  const color = getComputedStyle(probe).color
  probe.remove()
  return color
}

afterEach(() => {
  later?.remove()
  later = undefined
  document.body.innerHTML = ''
  root.removeAttribute('data-color-mode')
})

describe('a color mode, on a page whose own stylesheet loads later', () => {
  run('turns with Theme Toggle where a starter sets both schemes on the root', async () => {
    load(':root { color-scheme: light dark }')
    root.dataset.colorMode = 'light'
    document.body.innerHTML = '<helix-theme-toggle transition="none"></helix-theme-toggle>'
    const toggle = document.querySelector('helix-theme-toggle') as Updatable
    await toggle.updateComplete
    expect(drawn(document.body)).toBe(LIGHT)
    const changed = new Promise((done) => toggle.addEventListener('change', done, { once: true }))
    ;(part(toggle, 'button') as HTMLElement).click()
    await changed
    expect(root.dataset.colorMode).toBe('dark')
    expect(drawn(document.body)).toBe(DARK)
  })

  run('takes the attribute over a page that forces light', () => {
    load(':root { color-scheme: light }')
    expect(drawn(document.body)).toBe(LIGHT)
    root.dataset.colorMode = 'dark'
    expect(drawn(document.body)).toBe(DARK)
    root.dataset.colorMode = 'light'
    expect(drawn(document.body)).toBe(LIGHT)
  })

  run('leaves an element inside the page its own mode', () => {
    load(':root { color-scheme: light dark }')
    root.dataset.colorMode = 'dark'
    document.body.innerHTML =
      '<div data-color-mode="light"><div data-color-mode="dark"></div></div><p></p>'
    const light = document.body.firstElementChild as HTMLElement
    expect(drawn(light)).toBe(LIGHT)
    expect(drawn(light.firstElementChild as HTMLElement)).toBe(DARK)
    expect(drawn(document.querySelector('p') as HTMLElement)).toBe(DARK)
  })

  run('leaves a page with no attribute to its own stylesheet, and then to the system', () => {
    const system = matchMedia('(prefers-color-scheme: dark)').matches ? DARK : LIGHT
    expect(drawn(document.body)).toBe(system)
    load(':root { color-scheme: dark }')
    expect(drawn(document.body)).toBe(DARK)
    ;(later as HTMLStyleElement).textContent = ':root { color-scheme: light }'
    expect(drawn(document.body)).toBe(LIGHT)
  })

  run('leaves the colors a page sets on its own body', () => {
    load(`body { background-color: light-dark(${LIGHT}, ${DARK}) }`)
    root.dataset.colorMode = 'dark'
    expect(getComputedStyle(document.body).backgroundColor).toBe(DARK)
    root.dataset.colorMode = 'light'
    expect(getComputedStyle(document.body).backgroundColor).toBe(LIGHT)
  })
})
