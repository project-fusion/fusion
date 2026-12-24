import './along-a-row.css'

export function Example() {
  return (
    <div className="gallery">
      <helix-scroll-progress
        axis="inline"
        for="steps"
      ></helix-scroll-progress>
      <div
        className="steps"
        id="steps"
      >
        <helix-card>Plan the release</helix-card>
        <helix-card>Write the notes</helix-card>
        <helix-card>Test the build</helix-card>
        <helix-card>Ship it</helix-card>
        <helix-card>Tell customers</helix-card>
      </div>
    </div>
  )
}
