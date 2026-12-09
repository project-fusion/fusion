import './preview.css'

export function Example() {
  return (
    <div className="reader">
      <helix-scroll-progress for="article"></helix-scroll-progress>
      <div
        className="article"
        id="article"
      >
        <helix-text>
          <p>Version 4.2 moves invoices to the new ledger.</p>
          <p>
            Every invoice issued since March now carries its ledger entry, so a refund finds the
            line it reverses.
          </p>
          <p>Exports gain a currency column, and totals in a mixed export sum per currency.</p>
          <p>The reminder schedule is per customer: weekly, fortnightly or monthly.</p>
          <p>Overdue invoices sort to the top of the list, oldest first.</p>
          <p>Search finds an invoice by its number, its customer or its amount.</p>
          <p>Bulk actions now cover archive, resend and download.</p>
          <p>The old ledger stays readable until the end of the year.</p>
        </helix-text>
      </div>
    </div>
  )
}
