import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

/** A section whose rows carry icons, and a section of plain rows. */
const sections = `
  <div style="inline-size: 280px">
    <helix-menu-section label="With icons">
      <helix-menu-item value="a"><helix-icon name="gear" slot="start"></helix-icon>Settings</helix-menu-item>
    </helix-menu-section>
    <helix-menu-section label="Plain">
      <helix-menu-item value="b">Help</helix-menu-item>
    </helix-menu-section>
  </div>`

/** Where a part's content starts: its box's left edge plus its leading padding. */
const contentLeft = (element: HTMLElement): number =>
  element.getBoundingClientRect().left +
  Number.parseFloat(getComputedStyle(element).paddingInlineStart)

/** Registered only where there is layout to measure, as the tree's geometry is. */
const geometry = hasLayout() ? test : (): void => {}

/* A heading starts at the row's inset, level with the rows' icons, never past
   the leading column (the owner, December 14, 2026). */
describe('menu section heading geometry', () => {
  geometry('over rows with icons, the heading starts where the icons start', async () => {
    const host = await mount(sections)
    const [section] = host.querySelectorAll<HTMLElement>('helix-menu-section')
    const item = section?.querySelector<HTMLElement>('helix-menu-item') as HTMLElement
    const heading = part(section as HTMLElement, 'heading') as HTMLElement
    expect(Math.round(contentLeft(heading))).toBe(
      Math.round((part(item, 'start') as HTMLElement).getBoundingClientRect().left),
    )
  })

  geometry('over plain rows, the heading starts where the labels start', async () => {
    const host = await mount(sections)
    const [, section] = host.querySelectorAll<HTMLElement>('helix-menu-section')
    const heading = part(section as HTMLElement, 'heading') as HTMLElement
    const item = section?.querySelector<HTMLElement>('helix-menu-item') as HTMLElement
    expect(Math.round(contentLeft(heading))).toBe(
      Math.round(contentLeft(part(item, 'item') as HTMLElement)),
    )
  })
})

/* A menu that opens on a section sits its heading as close under the top as
   a row's words, and a later section keeps its step above (the owner,
   December 17, 2026). */
describe('menu section heading at the top of a menu', () => {
  geometry(
    'the opening section takes a short step above its heading, and the next a full one',
    async () => {
      const host = (await mount(`<helix-menu label="Account" open>
      <button slot="trigger">Account</button>
      <helix-menu-section label="Avery Lee">
        <helix-menu-item value="app">Open the App</helix-menu-item>
      </helix-menu-section>
      <helix-menu-section label="More">
        <helix-menu-item value="help">Help</helix-menu-item>
      </helix-menu-section>
    </helix-menu>`)) as HTMLElement & { updateComplete: Promise<unknown> }
      await host.updateComplete
      for (const one of host.querySelectorAll<HTMLElement & { updateComplete?: Promise<unknown> }>(
        '*',
      )) {
        await one.updateComplete
      }
      const [first, second] = host.querySelectorAll<HTMLElement>('helix-menu-section')
      const stepAbove = (section: HTMLElement | undefined): number =>
        Number.parseFloat(
          getComputedStyle(part(section as HTMLElement, 'heading') as HTMLElement)
            .paddingBlockStart,
        )
      expect(stepAbove(first)).toBeLessThan(stepAbove(second))
    },
  )
})
