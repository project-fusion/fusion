const prices = [
  { amount: 1250, currency: 'USD', locale: 'en-US', terms: 'per year' },
  { amount: 1250.5, currency: 'EUR', locale: 'de-DE', terms: 'pro Jahr' },
  { amount: 125000, currency: 'INR', locale: 'en-IN', terms: 'per year' },
]

export function Example() {
  return (
    <div className="terms">
      {prices.map(({ amount, currency, locale, terms }) => (
        <helix-price
          amount={amount}
          currency={currency}
          key={currency}
          locale={locale}
        >
          <span slot="description">{terms}</span>
        </helix-price>
      ))}
    </div>
  )
}
