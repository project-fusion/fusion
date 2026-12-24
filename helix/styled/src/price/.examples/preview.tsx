export function Example() {
  return (
    <helix-price
      amount={2680}
      className="price"
      compare-at={3080}
      currency="USD"
    >
      <span slot="description">Per camper, with a $1,500 deposit</span>
    </helix-price>
  )
}
