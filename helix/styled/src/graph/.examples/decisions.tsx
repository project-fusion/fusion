import type { HelixGraph } from '@fusion.dev/helix'

/* Each decision belongs to the team that made it; the company's own sit in the middle. */
const nodes: HelixGraph['nodes'] = [
  { group: 'Company', id: 'plans', label: 'Plans are billed monthly' },
  { group: 'Company', id: 'ceiling', label: 'Free AI has a daily ceiling' },
  { group: 'Company', id: 'seats', label: 'Add-ons are sold per person' },
  { group: 'Company', id: 'launch', label: 'The public launch is in February' },
  { group: 'Memory', id: 'trust', label: 'Only a person raises trust' },
  { group: 'Memory', id: 'hosted', label: 'Team memory is hosted per organization' },
  { group: 'Memory', id: 'held', label: 'Shared facts wait for a confirm' },
  { group: 'Memory', id: 'forget', label: 'Forgetting removes what a fact rests on' },
  { group: 'Design', id: 'ink', label: 'Primary buttons are ink' },
  { group: 'Design', id: 'borders', label: 'Light borders match the theme' },
  { group: 'Design', id: 'motion', label: 'Menus open without overshoot' },
  { group: 'Billing', id: 'stripe', label: 'Billing runs on Stripe' },
  { group: 'Billing', id: 'leaver', label: "A leaver's card comes off at once" },
  { group: 'Billing', id: 'invoices', label: 'Teams can pay by invoice' },
  { group: 'Sites', id: 'limits', label: 'Free sites hold fifty pages' },
  { group: 'Sites', id: 'hosted-sites', label: 'Free sites are invite only' },
  { group: 'Sites', id: 'typing', label: 'Enter saves a one-line field' },
  { group: 'Releases', id: 'one-repo', label: 'Every product releases from one repository' },
  { group: 'Releases', id: 'signed', label: 'Update files are signed' },
  { group: 'Releases', id: 'macos', label: 'The desktop app needs macOS 13.4' },
  { group: 'Support', id: 'status', label: 'A status page comes before the beta' },
  { group: 'Support', id: 'runbooks', label: 'Every outage has a runbook' },
]

/* A link runs from a decision to one it rests on. */
const links: HelixGraph['links'] = [
  { source: 'trust', target: 'held' },
  { source: 'held', target: 'hosted' },
  { source: 'hosted', target: 'seats' },
  { source: 'ink', target: 'borders' },
  { source: 'stripe', target: 'plans' },
  { source: 'leaver', target: 'stripe' },
  { source: 'invoices', target: 'leaver' },
  { source: 'limits', target: 'plans' },
  { source: 'one-repo', target: 'signed' },
  { source: 'signed', target: 'macos' },
  { source: 'status', target: 'runbooks' },
  { source: 'ceiling', target: 'plans' },
  { source: 'forget', target: 'trust' },
  { source: 'launch', target: 'stripe' },
  { source: 'hosted-sites', target: 'limits' },
]

export function Example() {
  return (
    <>
      {/* Preview frame: data-preview-graph="radial" has the frame connect the radial driver; on your page, connectGraph(frame, radialDriver(box, { center: 'Company' })) from @fusion.dev/helix-graph and @fusion.dev/helix-graph/radial does. */}
      <helix-graph
        data-preview-graph="radial"
        data-preview-graph-center="Company"
        label="Decisions"
        legend
        links={links}
        nodes={nodes}
      >
        <div data-preview-graph-canvas></div>
      </helix-graph>
    </>
  )
}
