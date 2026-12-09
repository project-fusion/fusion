export function Example() {
  return (
    <helix-breadcrumbs
      aria-label="Breadcrumb"
      max-items={3}
    >
      <helix-breadcrumb href="#home">Home</helix-breadcrumb>
      <helix-breadcrumb href="#projects">Projects</helix-breadcrumb>
      <helix-breadcrumb href="#redesign">Website redesign</helix-breadcrumb>
      <helix-breadcrumb href="#files">Files</helix-breadcrumb>
      <helix-breadcrumb current>Settings</helix-breadcrumb>
    </helix-breadcrumbs>
  )
}
