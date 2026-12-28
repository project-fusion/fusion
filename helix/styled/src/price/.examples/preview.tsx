export function Example() {
  return (
    <helix-price
      amount={1200}
      className="price"
      compare-at={1450}
      currency="USD"
    >
      <span slot="description">Per person, with a $300 deposit</span>
    </helix-price>
  )
}
