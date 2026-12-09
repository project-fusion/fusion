export function Example() {
  return (
    <helix-tabs
      default-active="day"
      label="Range"
      marker="segmented"
      width="full"
    >
      <helix-tab value="day">Day</helix-tab>
      <helix-tab value="week">Week</helix-tab>
      <helix-tab value="month">Month</helix-tab>
      <helix-tab-panel
        slot="panels"
        value="day"
      >
        The events on today's calendar.
      </helix-tab-panel>
      <helix-tab-panel
        slot="panels"
        value="week"
      >
        The events from Monday to Sunday.
      </helix-tab-panel>
      <helix-tab-panel
        slot="panels"
        value="month"
      >
        The events in this month.
      </helix-tab-panel>
    </helix-tabs>
  )
}
