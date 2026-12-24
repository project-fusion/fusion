export function Example() {
  return (
    <helix-description-list direction="row">
      <helix-description-list-item label="Hours">
        <helix-text-diff
          from="Weekdays, 9 to 5"
          to="Open every day"
        />
      </helix-description-list-item>
      <helix-description-list-item label="Address">
        <helix-text-diff
          from="12 Shore Road, Madison"
          to="14 Shore Road, Madison"
        />
      </helix-description-list-item>
      <helix-description-list-item label="Notice">
        <helix-text-diff to="Registration opens March 1." />
      </helix-description-list-item>
      <helix-description-list-item label="Tagline">
        <helix-text-diff from="A summer to remember" />
      </helix-description-list-item>
    </helix-description-list>
  )
}
