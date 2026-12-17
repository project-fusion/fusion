import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { registerDom } from '@fusion.dev/helix-testing/dom'
import type { ReactiveController } from 'lit'
import { MaterialDefaultController } from './material-default-controller.js'

beforeAll(() => {
  registerDom()
})

/** A floating surface in a themed region: a real element, so its style is computed, holding its controllers. */
const surface = (theme: string | null) => {
  const region = document.createElement('div')
  if (theme !== null) {
    region.style.setProperty('--helix-material-default', theme)
  }
  const held: ReactiveController[] = []
  const element = Object.assign(document.createElement('div'), {
    addController: (controller: ReactiveController) => held.push(controller),
    material: undefined as string | undefined,
    open: false,
    removeController: () => {},
    requestUpdate: () => {},
    updateComplete: Promise.resolve(true),
  })
  region.append(element)
  document.body.append(region)
  new MaterialDefaultController(element)
  const connect = () => {
    for (const one of held) {
      one.hostConnected?.()
    }
  }
  const update = () => {
    for (const one of held) {
      one.hostUpdate?.()
    }
  }
  return { connect, element, region, update }
}

describe("a floating surface takes its theme's material", () => {
  test('one that names none takes the theme’s, as it connects', () => {
    const { connect, element } = surface('glass')
    connect()
    expect(element.material).toBe('glass')
  })

  test('the author’s material wins', () => {
    const { connect, element } = surface('glass')
    element.material = 'frosted'
    connect()
    expect(element.material).toBe('frosted')
  })

  test('a theme that names no material, or one that is not a material, leaves it unset', () => {
    const none = surface(null)
    none.connect()
    expect(none.element.material).toBeUndefined()
    const other = surface('solid')
    other.connect()
    expect(other.element.material).toBeUndefined()
  })

  test('each opening reads the theme again, so a changed theme is the next surface’s', () => {
    const { connect, element, region, update } = surface('glass')
    connect()
    region.style.setProperty('--helix-material-default', 'frosted')
    element.open = true
    update()
    expect(element.material).toBe('frosted')
    element.open = false
    update()
    region.style.removeProperty('--helix-material-default')
    element.open = true
    update()
    expect(element.material).toBeUndefined()
  })

  test('a material the author sets after the theme’s is kept from then on', () => {
    const { connect, element, region, update } = surface('glass')
    connect()
    element.material = 'clear'
    region.style.setProperty('--helix-material-default', 'frosted')
    element.open = true
    update()
    expect(element.material).toBe('clear')
  })
})
