const TRAIL = [
  { href: '#home', label: 'Home' },
  { href: '#projects', label: 'Projects' },
  { label: 'Website redesign' },
]

export function Example() {
  return <helix-breadcrumbs items={TRAIL}></helix-breadcrumbs>
}
