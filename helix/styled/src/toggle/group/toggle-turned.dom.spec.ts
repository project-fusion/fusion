import '@fusion.dev/helix-testing/dom/register'
import { beforeAll, describe, expect, test } from 'bun:test'
import { hasLayout, mount, part, registerDom, type Updatable } from '@fusion.dev/helix-testing/dom'

beforeAll(async () => {
  registerDom()
  await import('../index.js')
})

const markup = `<helix-toggle-group label="Showing" default-value="one">
  <helix-toggle value="one">Controls</helix-toggle>
  <helix-toggle value="two">Data</helix-toggle>
  <helix-toggle value="three">Surfaces</helix-toggle>
</helix-toggle-group>`

type Group = Updatable & { value: string }

/* The thumb chosen while the group is drawn turned: rotated, scaled and
   rotated, or tilted in 3D, as a card in a film or a zoomed preview draws it.
   A turned box's on-screen bounds are the bounds of its corners, and a thumb
   placed from them came out the wrong size and place: on the site's home page
   under `rotate(25deg)`, 70.5 by 11.4 where its item is laid out 60.3 by 30. */
if (hasLayout()) {
  describe('a toggle group drawn turned', () => {
    const settle = async (group: Updatable): Promise<void> => {
      await group.updateComplete
      await new Promise((done) => {
        requestAnimationFrame(() => {
          done(undefined)
        })
      })
      for (const moving of (part(group, 'indicator') as HTMLElement).getAnimations()) {
        moving.finish()
      }
    }

    /** Where the thumb says it is, in the track's own pixels. */
    const thumb = (group: Group): number[] => {
      const mark = part(group, 'indicator') as HTMLElement
      return ['x', 'y', 'inline-size', 'block-size'].map((name) =>
        Number.parseFloat(mark.style.getPropertyValue(`--indicator-${name}`)),
      )
    }

    /** Where the chosen item is laid out in the track, read with nothing turned. */
    const item = (group: Group, value: string): number[] => {
      const track = part(group, 'track') as HTMLElement
      const chosen = group.querySelector(`helix-toggle[value="${value}"]`) as HTMLElement
      const at = chosen.getBoundingClientRect()
      const own = track.getBoundingClientRect()
      return [
        at.left - own.left - track.clientLeft,
        at.top - own.top - track.clientTop,
        at.width,
        at.height,
      ]
    }

    for (const transform of [
      'rotate(25deg)',
      'rotate(-40deg) scale(1.3)',
      'perspective(600px) rotateX(20deg) rotateY(-25deg)',
      'skewX(15deg)',
    ]) {
      test(`chosen under ${transform}, the thumb lands on its item, within two pixels`, async () => {
        const holder = (await mount(`<div style="padding: 80px">${markup}</div>`)) as HTMLElement
        const group = holder.querySelector('helix-toggle-group') as unknown as Group
        await settle(group)
        const flat = item(group, 'three')

        holder.style.transform = transform
        group.value = 'three'
        await settle(group)
        const placed = thumb(group)
        holder.style.transform = ''

        /* Offsets are whole pixels, each one rounded, and a place is built
           from up to four of them, so two pixels is the tolerance. Measured
           before this, the thumb was 5 to 14 pixels out. */
        for (const [at, value] of placed.entries()) {
          expect(Math.abs(value - (flat[at] ?? 0))).toBeLessThanOrEqual(2)
        }
      })
    }

    /* Right to left, the mark travels from the right-hand edge, so its place
       is the distance from there, written negative. */
    test('right to left, chosen under rotate(25deg), the thumb lands on its item', async () => {
      const holder = (await mount(
        `<div dir="rtl" style="padding: 80px">${markup}</div>`,
      )) as HTMLElement
      const group = holder.querySelector('helix-toggle-group') as unknown as Group
      await settle(group)
      const track = part(group, 'track') as HTMLElement
      const chosen = group.querySelector('helix-toggle[value="three"]') as HTMLElement
      const at = chosen.getBoundingClientRect()
      const own = track.getBoundingClientRect()
      const flat = [-(own.right - at.right - track.clientLeft), at.width]

      holder.style.transform = 'rotate(25deg)'
      group.value = 'three'
      await settle(group)
      const [x = 0, , width = 0] = thumb(group)
      holder.style.transform = ''

      expect(Math.abs(x - (flat[0] ?? 0))).toBeLessThanOrEqual(2)
      expect(Math.abs(width - (flat[1] ?? 0))).toBeLessThanOrEqual(2)
    })

    test('a scale alone keeps the fraction of a pixel', async () => {
      const holder = (await mount(`<div style="padding: 80px">${markup}</div>`)) as HTMLElement
      const group = holder.querySelector('helix-toggle-group') as unknown as Group
      await settle(group)
      const flat = item(group, 'two')

      holder.style.transform = 'scale(1.3)'
      group.value = 'two'
      await settle(group)
      const placed = thumb(group)
      holder.style.transform = ''

      for (const [at, value] of placed.entries()) {
        expect(Math.abs(value - (flat[at] ?? 0))).toBeLessThan(0.1)
      }
    })
  })
}
