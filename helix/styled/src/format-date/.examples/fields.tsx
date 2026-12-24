import './fields.css'

export function Example() {
  return (
    <helix-flex
      direction="column"
      gap="sm"
    >
      <helix-text>
        Version 3:{' '}
        <helix-format-date
          date="2026-09-15"
          date-style="long"
          fields
        ></helix-format-date>
      </helix-text>
      <helix-text>
        Version 2:{' '}
        <helix-format-date
          date="2026-03-14"
          date-style="long"
          fields
        ></helix-format-date>
      </helix-text>
      <helix-text>
        Version 1:{' '}
        <helix-format-date
          date="2025-11-04"
          date-style="long"
          fields
        ></helix-format-date>
      </helix-text>
    </helix-flex>
  )
}
