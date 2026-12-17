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

/* The reading of an inherited custom property is the browser's, which happy-dom does not compute and core's specs do not run in: `shared/material/material-default.dom.spec.ts` asserts it on every floating family in Chromium and WebKit. These are what holds here: the author's word, and what is not a material. */
describe("a floating surface takes its theme's material", () => {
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
})
