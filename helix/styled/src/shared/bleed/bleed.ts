/* Stated on each family's property as `boolean | 'inset'`, never by this
   name: the manifest and the framework typings copy a property's type as
   written, and this name is not one the package exports. */
type TableBleed = boolean | 'inset'

/**
 * The `bleed` attribute of Table and Data Table: present is on, `inset` is the
 * inset form, and absent is off, written back the same way.
 */
export const bleedConverter = {
  fromAttribute: (value: string | null): TableBleed =>
    value === null ? false : value === 'inset' ? 'inset' : true,
  toAttribute: (value: TableBleed): string | null =>
    value === 'inset' ? 'inset' : value ? '' : null,
}
