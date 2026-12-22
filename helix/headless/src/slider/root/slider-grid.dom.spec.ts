import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { mount, part, registerDom, settle } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Slider = HTMLElement & { updateComplete: Promise<unknown>; value: string }

const slider = async (attributes: string): Promise<Slider> => {
  const host = (await mount(
    `<helix-headless-slider label="L" ${attributes}></helix-headless-slider>`,
  )) as Slider
  await settle(host)
  return host
}

/* The grid starts at `min`, so its values carry the places of `min` too. 1.5
   from 0.5 in steps of 1 was rounded to 2, which the native range moved to 2.5,
   and one ArrowRight then went to 5. */
describe('a slider whose `min` has more places than its `step`', () => {
  test.each([
    ['min="0.5" max="10.5" step="1" value="1.5"', '1.5'],
    ['min="0.25" max="2.25" step="0.5" value="0.75"', '0.75'],
    ['min="0" max="0.000001" step="0.0000001" value="0.0000003"', '3e-7'],
    ['min="0.5" max="10.5" step="1" range value="1.5,4.5"', '1.5,4.5'],
    ['min="0.5" max="5" step="1" value="5"', '4.5'],
  ])('%s holds %s', async (attributes, value) => {
    expect((await slider(attributes)).value).toBe(value)
  })
})

describe('a press on the track of a range', () => {
  const press = (host: Slider, type: string, clientX: number, pointerId = 1): void => {
    ;(part(host, 'field') as HTMLElement).dispatchEvent(
      new PointerEvent(type, { bubbles: true, button: 0, cancelable: true, clientX, pointerId }),
    )
  }

  /** Runs `act` on a track of 200 pixels from the left edge, with no thumb inset. */
  const laidOut = async (act: () => void): Promise<void> => {
    const real = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      const width = this.localName === 'span' ? 0 : 200
      return { bottom: 8, height: 8, left: 0, right: width, top: 0, width, x: 0, y: 0 } as DOMRect
    }
    try {
      act()
    } finally {
      HTMLElement.prototype.getBoundingClientRect = real
    }
  }

  const listen = (host: Slider): string[] => {
    const heard: string[] = []
    host.addEventListener('change', () => heard.push(host.value))
    return heard
  }

  test('says `change` only where the value moved', async () => {
    const host = await slider('range value="20,60"')
    const heard = listen(host)
    await laidOut(() => {
      press(host, 'pointerdown', 40)
      press(host, 'pointerup', 40)
    })
    expect(host.value).toBe('20,60')
    expect(heard).toEqual([])
    host.addEventListener('helix-before-change', (event) => event.preventDefault())
    await laidOut(() => {
      press(host, 'pointerdown', 80)
      press(host, 'pointerup', 80)
    })
    expect(heard).toEqual([])
  })

  test('follows the finger that started it', async () => {
    const host = await slider('range value="20,60"')
    const heard = listen(host)
    await laidOut(() => {
      press(host, 'pointerdown', 60)
      press(host, 'pointerdown', 180, 2)
      press(host, 'pointermove', 100, 2)
      press(host, 'pointerup', 100, 2)
    })
    expect(host.value).toBe('30,60')
    expect(heard).toEqual([])
    await laidOut(() => {
      press(host, 'pointermove', 80)
      press(host, 'pointerup', 80)
    })
    expect(heard).toEqual(['40,60'])
  })

  test('is let go as the slider leaves the page', async () => {
    const host = await slider('range value="20,60"')
    const heard = listen(host)
    await laidOut(() => {
      press(host, 'pointerdown', 60)
      host.remove()
      press(host, 'pointermove', 80)
      press(host, 'pointerup', 80)
    })
    expect(host.value).toBe('30,60')
    expect(heard).toEqual([])
  })
})
