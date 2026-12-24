export function Example() {
  return (
    <helix-settings-section
      description="What reaches you, and when."
      heading="Notifications"
    >
      <helix-settings-section-row description="When someone names you in a comment.">
        <label
          htmlFor="mentions"
          slot="label"
        >
          Mentions
        </label>
        <helix-switch
          default-checked
          id="mentions"
        />
      </helix-settings-section-row>
      <helix-settings-section-row description="One email with what changed since the last.">
        <label
          htmlFor="digest"
          slot="label"
        >
          Summary email
        </label>
        <helix-select
          default-value="weekly"
          id="digest"
        >
          <helix-option value="daily">Every day</helix-option>
          <helix-option value="weekly">Every week</helix-option>
          <helix-option value="never">Never</helix-option>
        </helix-select>
      </helix-settings-section-row>
      <helix-settings-section-row
        description="How loud a new message is."
        stacked
      >
        <label
          htmlFor="volume"
          slot="label"
        >
          Volume
        </label>
        <helix-slider
          default-value="60"
          id="volume"
        />
      </helix-settings-section-row>
    </helix-settings-section>
  )
}
