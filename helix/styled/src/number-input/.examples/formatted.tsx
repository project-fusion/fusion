export function Example() {
  return (
    <helix-number-input
      default-value="1200"
      format-options={{ currency: 'USD', style: 'currency' }}
      label="Budget"
      min={0}
      name="budget"
    ></helix-number-input>
  )
}
