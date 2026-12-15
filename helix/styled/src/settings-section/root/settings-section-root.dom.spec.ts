import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

type Section = Updatable & {
  description: string
  heading: string
  headingLevel: number
  stacked: boolean
}

/* Browser only: happy-dom lays nothing out. */
const geometry = hasLayout() ? test : (): void => {}

const FIELD = '<input aria-label="Workspace name" style="inline-size: 100%">'

describe('settings section', () => {
  test('is a section landmark named by its heading, at level 2 unless set', async () => {
    const section = (await mount(
      `<helix-settings-section heading="Name">${FIELD}</helix-settings-section>`,
    )) as Section
    const landmark = part(section, 'section') as HTMLElement
    const heading = section.shadowRoot?.getElementById(
      landmark.getAttribute('aria-labelledby') ?? '',
    )
    expect(landmark.localName).toBe('section')
    expect(heading).toBe(part(section, 'heading'))
    expect(heading?.getAttribute('role')).toBe('heading')
    expect(heading?.getAttribute('aria-level')).toBe('2')
    expect(heading?.textContent?.trim()).toBe('Name')
    section.headingLevel = 3
    await section.updateComplete
    expect(heading?.getAttribute('aria-level')).toBe('3')
  })

  test('a level out of range is held to the nearest heading', async () => {
    const section = (await mount(
      '<helix-settings-section heading="Name" heading-level="9"></helix-settings-section>',
    )) as Section
    expect(part(section, 'heading')?.getAttribute('aria-level')).toBe('6')
  })

  test('puts its fields in the body, and a slotted line in place of the description', async () => {
    const section = await mount(
      `<helix-settings-section heading="Name"><span slot="description">Shown on <a href="#x">invitations</a>.</span>${FIELD}</helix-settings-section>`,
    )
    const body = part(section, 'body')?.querySelector('slot') as HTMLSlotElement
    expect(body.assignedElements().map((one) => one.localName)).toEqual(['input'])
    expect(part(section, 'description')?.hasAttribute('hidden')).toBe(false)
  })

  test('draws no empty line where it has no description', async () => {
    const section = (await mount(
      `<helix-settings-section heading="Name">${FIELD}</helix-settings-section>`,
    )) as Section
    expect(part(section, 'description')?.hasAttribute('hidden')).toBe(true)
    section.description = 'Shown to everyone in the workspace.'
    await section.updateComplete
    expect(part(section, 'description')?.hasAttribute('hidden')).toBe(false)
  })

  test('reflects stacked, and carries no attribute of its own otherwise', async () => {
    const section = (await mount(
      '<helix-settings-section heading="Name"></helix-settings-section>',
    )) as Section
    expect(section.getAttributeNames()).toEqual(['heading'])
    section.stacked = true
    await section.updateComplete
    expect(section.hasAttribute('stacked')).toBe(true)
  })

  geometry(
    'sets the name beside the fields where there is room, and over them where there is not',
    async () => {
      const wide = await mount(
        `<div style="inline-size: 960px"><helix-settings-section heading="Name" description="Shown to everyone.">${FIELD}</helix-settings-section></div>`,
      )
      const section = wide.querySelector('helix-settings-section') as HTMLElement
      const head = (part(section, 'head') as HTMLElement).getBoundingClientRect()
      const body = (part(section, 'body') as HTMLElement).getBoundingClientRect()
      expect(body.left).toBeGreaterThan(head.right)
      expect(Math.round(body.top)).toBe(Math.round(head.top))

      const narrow = await mount(
        `<div style="inline-size: 360px"><helix-settings-section heading="Name" description="Shown to everyone.">${FIELD}</helix-settings-section></div>`,
      )
      const small = narrow.querySelector('helix-settings-section') as HTMLElement
      const smallHead = (part(small, 'head') as HTMLElement).getBoundingClientRect()
      const smallBody = (part(small, 'body') as HTMLElement).getBoundingClientRect()
      expect(smallBody.top).toBeGreaterThanOrEqual(smallHead.bottom)
      expect(Math.round(smallBody.left)).toBe(Math.round(smallHead.left))
    },
  )

  geometry(
    'stacked keeps the name over the fields at every width, and the last section draws no hairline',
    async () => {
      const page = await mount(
        `<div style="inline-size: 960px"><helix-settings-section heading="One">${FIELD}</helix-settings-section><helix-settings-section heading="Members" stacked>${FIELD}</helix-settings-section></div>`,
      )
      const [first, last] = [...page.querySelectorAll('helix-settings-section')] as HTMLElement[]
      const head = (part(last as HTMLElement, 'head') as HTMLElement).getBoundingClientRect()
      const body = (part(last as HTMLElement, 'body') as HTMLElement).getBoundingClientRect()
      expect(body.top).toBeGreaterThanOrEqual(head.bottom)
      const edge = (one: HTMLElement): string =>
        getComputedStyle(part(one, 'section') as HTMLElement).borderBottomColor
      expect(edge(first as HTMLElement)).not.toBe('rgba(0, 0, 0, 0)')
      expect(edge(last as HTMLElement)).toBe('rgba(0, 0, 0, 0)')
    },
  )
})
