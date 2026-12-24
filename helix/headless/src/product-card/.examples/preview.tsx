export function Example() {
  return (
    <helix-headless-product-card
      className="product"
      href="#map-tee"
      label="Map Tee"
    >
      <img
        alt=""
        slot="media"
        src="/media/shop/tee.svg"
      />
      <helix-headless-price
        amount={28}
        compare-at={35}
        currency="USD"
        slot="price"
      />
      2 colors, S to 2XL
    </helix-headless-product-card>
  )
}
