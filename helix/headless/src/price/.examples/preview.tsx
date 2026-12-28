export function Example() {
  return (
    <helix-headless-price
      amount={1200}
      compare-at={1450}
      currency="USD"
    >
      <span slot="description">Per person, with a $300 deposit</span>
    </helix-headless-price>
  )
}
