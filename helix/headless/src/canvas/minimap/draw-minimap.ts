import { html, nothing, svg, type TemplateResult } from 'lit'

/*
 * **One drawing of a board's minimap, in two places**: a corner of the board,
 * and `CanvasMinimap` wherever a page puts it. The board says what is in it
 * and answers a press in both.
 */

/** A box in the board's own units. */
interface Box {
  readonly height: number
  readonly width: number
  readonly x: number
  readonly y: number
}

/** What a minimap shows, and what a press on it calls. */
export interface MinimapView {
  /** Every card and what is on screen, with room around them. */
  readonly area: Box
  readonly nodes: readonly (Box & { readonly type?: string | undefined })[]
  readonly onPointer: (event: PointerEvent) => void
  /** The part of the board on screen. */
  readonly screen: Box
}

/** Each card as a box, and a frame around what is on screen. */
export const drawMinimap = ({ area, nodes, onPointer, screen }: MinimapView): TemplateResult =>
  /* A size of its own, which a sheet overrides: one drawn from the viewBox
     alone took its height from the area's shape, and in the flow of a headless
     region that moved the box the area is measured from. */
  html`<svg
    part="minimap"
    aria-hidden="true"
    height="120"
    preserveAspectRatio="xMidYMid meet"
    viewBox=${`${area.x} ${area.y} ${area.width} ${area.height}`}
    width="160"
    @pointerdown=${onPointer}
    @pointermove=${onPointer}
  >
    ${nodes.map(
      (node) =>
        svg`<rect part="minimap-node" data-group=${node.type === 'group' ? '' : nothing} x=${node.x} y=${node.y} width=${node.width} height=${node.height} />`,
    )}
    ${svg`<rect part="minimap-view" x=${screen.x} y=${screen.y} width=${screen.width} height=${screen.height} />`}
  </svg>`
