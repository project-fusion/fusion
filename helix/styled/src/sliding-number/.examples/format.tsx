export function Example() {
  return (
    <helix-description-list direction="row">
      <helix-description-list-item label="Revenue">
        <helix-sliding-number
          formatOptions={{ currency: 'USD', style: 'currency' }}
          value={1284.5}
        ></helix-sliding-number>
      </helix-description-list-item>
      <helix-description-list-item label="Growth">
        <helix-sliding-number
          formatOptions={{ style: 'percent' }}
          value={0.12}
        ></helix-sliding-number>
      </helix-description-list-item>
      <helix-description-list-item label="Visitors">
        <helix-sliding-number
          formatOptions={{ notation: 'compact' }}
          value={48200}
        ></helix-sliding-number>
      </helix-description-list-item>
    </helix-description-list>
  )
}
