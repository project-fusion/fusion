const products = [
  { amount: 28, details: '2 colors, S to 2XL', name: 'Map Tee', photo: 'tee', was: 35 },
  { amount: 18, details: '12 ounces', name: 'Enamel Mug', photo: 'mug' },
  { amount: 42, details: 'One size', fit: 'contain', name: 'Beach Towel', photo: 'towel' },
] as const

export function Example() {
  return (
    <div className="products">
      {products.map((product) => (
        <helix-product-card
          fit={'fit' in product ? product.fit : undefined}
          href={`#${product.photo}`}
          key={product.name}
          label={product.name}
        >
          <img
            alt=""
            slot="media"
            src={`/media/shop/${product.photo}.svg`}
          />
          <helix-price
            amount={product.amount}
            compare-at={'was' in product ? product.was : undefined}
            currency="USD"
            slot="price"
          />
          {product.details}
        </helix-product-card>
      ))}
    </div>
  )
}
