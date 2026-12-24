/** The values `current` takes, which are `aria-current`'s. */
export type MegamenuItemCurrent = 'date' | 'location' | 'page' | 'step' | 'time' | 'true'

/** Reads `current` from its attribute: absent or `false` is not current, and a bare `current` is `true`. */
export const currentFromAttribute = (value: string | null): MegamenuItemCurrent | undefined =>
  value === null || value === 'false' ? undefined : ((value || 'true') as MegamenuItemCurrent)
