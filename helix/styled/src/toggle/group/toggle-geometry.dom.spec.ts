import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

const markup = `<helix-toggle-group label="Color mode" default-value="light">
  <helix-toggle value="system">System</helix-toggle>
  <helix-toggle value="light">Light</helix-toggle>
  <helix-toggle value="dark">Dark</helix-toggle>
</helix-toggle-group>`

/* Where the thumb lands and how it is inset, which is this tier's drawing. The
   headless tier has no thumb to place, so the numbers there are the box's own and
   mean nothing. Selection, the form value and the keyboard stay on the base. */
if (hasLayout()) {
  describe('toggle group geometry', () => {
    /* The indicator is placed from a measurement and slides there, so the box it
       reports mid-flight is not the box it rests at.
 
       Ended rather than waited out. A sleep long enough to be safe went over the
       runner's two second budget, and one short enough to fit would pass only on
       a fast machine. Awaiting `finished` is worse: a transition in a document
       the browser is not painting is started and then never advanced, so the
       promise never settles and the spec hangs. That is every backgrounded tab,
       not a quirk of one. `finish()` puts the transition at its end state
       synchronously and asks nothing of the timeline, so this reads the same
       geometry whether or not anyone is looking at it. */
    const settle = async (group: Updatable): Promise<void> => {
      await group.updateComplete
      for (const moving of (part(group, 'indicator') as HTMLElement).getAnimations()) {
        moving.finish()
      }
    }

    /* On a glass surface the thumb is a lens: it lets the track through and
       filters it, and with no glass around it is the solid marker it was. Read
       from the computed style, so the tokens the surface sets are what is held,
       wherever they are written. */
    test('the thumb is glass on a glass surface, and solid elsewhere', async () => {
      const wrapper = (await mount(`<div data-material="glass">${markup}</div>`)) as HTMLElement
      const onGlass = wrapper.querySelector('helix-toggle-group') as unknown as Updatable
      await settle(onGlass)
      const glassy = getComputedStyle(part(onGlass, 'indicator') as HTMLElement)
      expect(glassy.backdropFilter).toContain('blur(')
      const plain = (await mount(markup)) as Updatable
      await settle(plain)
      expect(getComputedStyle(part(plain, 'indicator') as HTMLElement).backdropFilter).toBe('none')
    })

    test('the thumb sits exactly on the segment it marks', async () => {
      const group = (await mount(markup)) as Updatable & { value: string }
      await settle(group)

      for (const value of ['system', 'light', 'dark']) {
        group.value = value
        await settle(group)

        const indicator = part(group, 'indicator') as HTMLElement
        const segment = group.querySelector(`helix-toggle[value="${value}"]`) as HTMLElement
        const marker = indicator.getBoundingClientRect()
        const target = segment.getBoundingClientRect()

        /* Before anything is compared, because every one of these compares two
           measurements and zero equals zero. An unlaid-out runner passes all four
           while measuring nothing at all, green against a known misplacement. */
        expect(target.width).toBeGreaterThan(0)
        expect(marker.width).toBeGreaterThan(0)

        expect(Math.abs(marker.left - target.left)).toBeLessThan(1)
        expect(Math.abs(marker.top - target.top)).toBeLessThan(1)
        expect(Math.abs(marker.width - target.width)).toBeLessThan(1)
        expect(Math.abs(marker.height - target.height)).toBeLessThan(1)
      }
    })

    test('the thumb is inset evenly on every side of the track', async () => {
      // Even gaps are the whole job of a thing sitting in a groove, and the
      // asymmetry this catches reads as "the spacing is off" rather than as a
      // misplacement, which is why it survived being looked at.
      const group = (await mount(markup)) as Updatable & { value: string }
      group.value = 'system'
      await settle(group)

      /* The track, not the host. The host is the whole stack, a label and a hint
         included, so its box is not the groove's: measured against the host this
         would assert the inset from the top of a label. */
      const track = (part(group, 'track') as HTMLElement).getBoundingClientRect()
      expect(track.width).toBeGreaterThan(0)
      const marker = (part(group, 'indicator') as HTMLElement).getBoundingClientRect()
      const above = marker.top - track.top
      const below = track.bottom - marker.bottom
      const before = marker.left - track.left

      expect(Math.abs(above - below)).toBeLessThan(1)
      expect(Math.abs(above - before)).toBeLessThan(1)
    })

    /* **The groove is the same groove however a theme sets surfaces apart.** It
       read the surfaces' own edge, which a theme on shadows or fills turns off,
       and its segments kept room for it, so they sat 4 pixels from the top and 6
       from the foot, under a card's shadow. The width is a bare `0` here because
       that is what the theme engine writes, and `calc()` refuses it. */
    const separations = {
      borders: '--helix-border-surface: 1px; --helix-shadow-surface: none',
      fills: '--helix-border-surface: 0; --helix-shadow-surface: none',
      shadows: '--helix-border-surface: 0; --helix-shadow-surface: 0 4px 12px #0002',
    }
    const layouts = {
      bleed: { attributes: 'bleed', rows: 1 },
      column: { attributes: 'orientation="vertical"', rows: 3 },
      even: { attributes: 'layout="even"', rows: 1 },
      row: { attributes: '', rows: 1 },
      'two rows': { attributes: '', rows: 2 },
    }
    for (const [separation, theme] of Object.entries(separations)) {
      for (const [layout, { attributes, rows }] of Object.entries(layouts)) {
        test(`a segmented ${layout} is inset evenly where surfaces are set apart by ${separation}`, async () => {
          for (const density of ['sm', 'md', 'lg']) {
            const region = (await mount(
              `<div data-density="${density}" style="padding: 2rem; ${theme}"><div>
                <helix-toggle-group label="Show" marker="segmented" ${attributes} default-value="waiting">
                  <helix-toggle value="waiting">Waiting</helix-toggle>
                  <helix-toggle value="done">Done</helix-toggle>
                  <helix-toggle value="archived">Archived</helix-toggle>
                </helix-toggle-group>
              </div></div>`,
            )) as HTMLElement
            const group = region.querySelector('helix-toggle-group') as unknown as Updatable &
              HTMLElement
            await settle(group)
            const track = part(group, 'track') as HTMLElement
            if (layout === 'two rows') {
              /* Too narrow for the third segment, whatever the density. */
              const box = region.firstElementChild as HTMLElement
              box.style.inlineSize = `${track.getBoundingClientRect().width - 20}px`
              await settle(group)
            }
            const style = getComputedStyle(track)
            const outer = track.getBoundingClientRect()
            const segments = [...group.querySelectorAll('helix-toggle')].map((segment) =>
              segment.getBoundingClientRect(),
            )
            expect(new Set(segments.map(({ top }) => Math.round(top))).size).toBe(rows)

            const inset =
              Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.paddingTop)
            const gaps = [
              Math.min(...segments.map(({ top }) => top)) - outer.top,
              outer.bottom - Math.max(...segments.map(({ bottom }) => bottom)),
              Math.min(...segments.map(({ left }) => left)) - outer.left,
              outer.right - Math.max(...segments.map(({ right }) => right)),
            ]
            for (const gap of gaps) {
              expect(gap).toBeCloseTo(inset, 1)
            }

            /* The edge and no lift, so it reads as a groove on any ground. */
            expect(Number.parseFloat(style.borderTopWidth)).toBe(1)
            expect(style.boxShadow).toBe('none')
            expect(Number.parseFloat(style.borderTopLeftRadius)).toBeGreaterThan(0)
            region.remove()
          }
        })
      }
    }

    /* An icon alone sits in the middle of its segment, at each size. In a line
       of text it sat on the baseline, 2.75 pixels high, with the line's room for
       descenders under it. A square SVG stands in for the icon: it counts as one,
       and it draws its whole box, so its box is the glyph. */
    for (const size of ['sm', 'md']) {
      test(`an icon alone is centered in its segment at ${size}`, async () => {
        const glyph =
          '<svg width="16" height="16" viewBox="0 0 16 16"><rect width="16" height="16"/></svg>'
        const wrapper =
          (await mount(`<div data-density="${size}"><helix-toggle-group label="Mode" default-value="light">
  <helix-toggle value="light" aria-label="Light">${glyph}</helix-toggle>
  <helix-toggle value="dark" aria-label="Dark">${glyph}</helix-toggle>
</helix-toggle-group></div>`)) as HTMLElement
        const group = wrapper.querySelector('helix-toggle-group') as unknown as Updatable &
          HTMLElement
        await settle(group)
        for (const toggle of group.querySelectorAll('helix-toggle')) {
          const item = (part(toggle as HTMLElement, 'item') as HTMLElement).getBoundingClientRect()
          const icon = (toggle.querySelector('svg') as SVGElement).getBoundingClientRect()
          expect(item.height).toBeGreaterThan(0)
          expect(icon.height).toBeGreaterThan(0)
          expect(
            Math.abs((icon.top + icon.bottom) / 2 - (item.top + item.bottom) / 2),
          ).toBeLessThan(0.5)
          expect(
            Math.abs((icon.left + icon.right) / 2 - (item.left + item.right) / 2),
          ).toBeLessThan(0.5)
        }
      })
    }

    /* Words still end in an ellipsis where the segment is narrower: centering an
       icon must not make the label a box that cannot cut its text short. */
    test('a label longer than its segment still ends in an ellipsis', async () => {
      const group =
        (await mount(`<div style="inline-size: 160px"><helix-toggle-group label="View" default-value="a">
  <helix-toggle value="a">A label much too long for a segment this narrow</helix-toggle>
  <helix-toggle value="b">B</helix-toggle>
</helix-toggle-group></div>`)) as HTMLElement
      const toggle = group.querySelector('helix-toggle') as HTMLElement
      await (group.querySelector('helix-toggle-group') as unknown as Updatable).updateComplete
      const label = part(toggle, 'label') as HTMLElement
      const style = getComputedStyle(label)
      expect(label.clientWidth).toBeGreaterThan(0)
      expect(label.scrollWidth).toBeGreaterThan(label.clientWidth)
      expect(style.textOverflow).toBe('ellipsis')
      expect(style.display).not.toContain('flex')
    })

    /* The keyline rule of December 18, 2026: under `bleed` the thumb, which
       is the state fill, starts the fill outdent, 12px, before the group's
       edge, and the first label lands on that edge. The track keeps its edge
       and padding, so it starts that inset further out. */
    test('under `bleed`, a segmented thumb hangs 12px and the first label is on the edge', async () => {
      const region = (await mount(
        `<div style="padding: 2rem"><helix-toggle-group label="Show" marker="segmented" bleed default-value="waiting">
          <helix-toggle value="waiting">Waiting</helix-toggle>
          <helix-toggle value="done">Done</helix-toggle>
        </helix-toggle-group></div>`,
      )) as HTMLElement
      const group = region.querySelector('helix-toggle-group') as unknown as Updatable & HTMLElement
      await settle(group)
      const edge = group.getBoundingClientRect().left
      const track = part(group, 'track') as HTMLElement
      const thumb = part(group, 'indicator') as HTMLElement
      const style = getComputedStyle(track)
      const inset =
        Number.parseFloat(style.borderInlineStartWidth) +
        Number.parseFloat(style.paddingInlineStart)
      expect(inset).toBeGreaterThan(0)
      expect(edge - thumb.getBoundingClientRect().left).toBeCloseTo(12, 0)
      expect(edge - track.getBoundingClientRect().left).toBeCloseTo(12 + inset, 0)
      /* Both segments on one line, so neither label is centered in a wrapped row. */
      const [first, second] = [...region.querySelectorAll('helix-toggle')]
      expect(second?.getBoundingClientRect().top).toBeCloseTo(
        first?.getBoundingClientRect().top ?? 0,
        0,
      )
      const range = document.createRange()
      range.selectNodeContents(first?.firstChild as Node)
      expect(range.getBoundingClientRect().left).toBeCloseTo(edge, 0)
    })

    /* The owner's rule for a thumb in a track: its corner is the track's less
       the whole inset between them, the edge and the padding, so the curves nest. */
    test('under `bleed`, the thumb is concentric with its track', async () => {
      const group = (await mount(
        `<helix-toggle-group label="Show" marker="segmented" bleed default-value="waiting">
          <helix-toggle value="waiting">Waiting</helix-toggle>
          <helix-toggle value="done">Done</helix-toggle>
        </helix-toggle-group>`,
      )) as unknown as Updatable & HTMLElement
      await settle(group)
      const track = getComputedStyle(part(group, 'track') as HTMLElement)
      const thumb = getComputedStyle(part(group, 'indicator') as HTMLElement)
      const inset =
        Number.parseFloat(track.borderInlineStartWidth) +
        Number.parseFloat(track.paddingInlineStart)
      expect(Number.parseFloat(thumb.borderStartStartRadius)).toBeGreaterThan(0)
      expect(Number.parseFloat(track.borderStartStartRadius)).toBeCloseTo(
        Number.parseFloat(thumb.borderStartStartRadius) + inset,
        1,
      )
    })
  })
}
