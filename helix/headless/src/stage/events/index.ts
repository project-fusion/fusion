/*
 * The stage events: one class each, typed on `addEventListener` for the
 * stage element and registered with core's list of names.
 */
import { registerEventNames } from '@fusion.dev/helix-core'
import { HelixStageInsetsEvent } from './stage-insets.js'
import { HelixStageSafeAreaEvent } from './stage-safe-area.js'

export type { StageInsetsDetail, StageSafeAreaDetail } from './details.js'
export { HelixStageInsetsEvent, HelixStageSafeAreaEvent }

const registry = {
  HelixStageInsetsEvent,
  HelixStageSafeAreaEvent,
} as const

type Registry = typeof registry

type StageEventMap = {
  [K in keyof Registry as Registry[K]['eventName']]: InstanceType<Registry[K]>
}

declare global {
  interface HTMLElementEventMap extends StageEventMap {}
}

registerEventNames(Object.values(registry).map((one) => one.eventName))
