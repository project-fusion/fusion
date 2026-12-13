import { type MarkId, ProductMark } from '@/components/product-mark/product-mark'
import type { ProductState } from '@/content/products/products'
import { showsState, stateAppearance } from '@/content/products/products'
import styles from './product-eyebrow.module.css'

/**
 * The product's name over a product page's headline: its mark, small and
 * without a tile, its name, and its state where it is not released.
 *
 * It replaces the large mark the heroes carried (the owner, December 13,
 * 2026), so the page names its product once, at the size of a label, and the
 * headline says what it does.
 */
export function ProductEyebrow({
  mark,
  name,
  state,
}: {
  mark: MarkId
  name: string
  state: ProductState
}) {
  return (
    <p className={styles.eyebrow}>
      <ProductMark bare id={mark} size={24} />
      <span className={styles.name}>{name}</span>
      {showsState(state) && (
        <helix-tag data-density="sm" tone={stateAppearance(state)}>
          {state}
        </helix-tag>
      )}
    </p>
  )
}
