/*
 * The Edit Overlay's events: one class each, typed on `addEventListener` and
 * registered with core's list of names.
 */
import { registerEventNames } from '@fusion.dev/helix-core'
import { HelixBlockAddEvent } from './block-add.js'
import { HelixBlockDuplicateEvent } from './block-duplicate.js'
import { HelixBlockHideEvent } from './block-hide.js'

export type { BlockAddDetail, BlockDetail } from './details.js'
export { HelixBlockAddEvent, HelixBlockDuplicateEvent, HelixBlockHideEvent }

const registry = {
  HelixBlockAddEvent,
  HelixBlockDuplicateEvent,
  HelixBlockHideEvent,
} as const

type Registry = typeof registry

type EditOverlayEventMap = {
  [K in keyof Registry as Registry[K]['eventName']]: InstanceType<Registry[K]>
}

declare global {
  interface HTMLElementEventMap extends EditOverlayEventMap {}
}

registerEventNames(Object.values(registry).map((one) => one.eventName))
