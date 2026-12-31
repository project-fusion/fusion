import './graph.css'

const nodes = [
  { group: 'Product', id: 'roadmap', label: 'Roadmap', x: 0, y: 0 },
  { group: 'Product', id: 'pricing', label: 'Pricing', x: -42, y: 26 },
  { group: 'Product', id: 'plans', label: 'Plans and tiers', x: -72, y: 4 },
  { group: 'Product', id: 'onboarding', label: 'Onboarding', x: -30, y: -30 },
  { group: 'Product', id: 'release', label: 'Release checklist', x: 14, y: 34 },
  { group: 'People', id: 'hiring', label: 'Hiring plan', x: 44, y: 22 },
  { group: 'People', id: 'interviews', label: 'Interview guide', x: 78, y: 34 },
  { group: 'People', id: 'handbook', label: 'Handbook', x: 70, y: 0 },
  { group: 'People', id: 'leave', label: 'Time off', x: 96, y: -14 },
  { group: 'Customers', id: 'support', label: 'Support playbook', x: -6, y: -48 },
  { group: 'Customers', id: 'churn', label: 'Churn review', x: -58, y: -44 },
  { group: 'Customers', id: 'interviews-q4', label: 'Customer interviews', x: 34, y: -36 },
  { group: 'Customers', id: 'escalations', label: 'Escalations', x: -2, y: -78 },
  { group: 'Money', id: 'budget', label: 'Budget', x: 20, y: 62 },
  { group: 'Money', id: 'forecast', label: 'Forecast', x: 54, y: 72 },
  { group: 'Money', id: 'invoices', label: 'Invoices', x: -20, y: 74 },
]

const links = [
  { source: 'roadmap', target: 'pricing' },
  { source: 'roadmap', target: 'onboarding' },
  { source: 'release', target: 'roadmap' },
  { source: 'hiring', target: 'roadmap' },
  { source: 'interviews-q4', target: 'roadmap' },
  { source: 'support', target: 'roadmap' },
  { source: 'pricing', target: 'plans' },
  { source: 'churn', target: 'onboarding' },
  { source: 'churn', target: 'pricing' },
  { source: 'support', target: 'escalations' },
  { source: 'support', target: 'churn' },
  { source: 'hiring', target: 'interviews' },
  { source: 'handbook', target: 'leave' },
  { source: 'handbook', target: 'hiring' },
  { source: 'budget', target: 'release' },
  { source: 'budget', target: 'hiring' },
  { source: 'budget', target: 'forecast' },
  { source: 'invoices', target: 'budget' },
  { source: 'invoices', target: 'pricing' },
]

export function Example() {
  return (
    <helix-stage presentation="auto">
      {/* Preview frame: data-preview-graph has the frame connect Sigma.js; on your page, connectGraph(frame, sigmaDriver(sigma)) does. */}
      <helix-graph
        data-preview-graph="sigma"
        default-active="roadmap"
        id="wiki"
        label="Company wiki"
        legend
        links={links}
        no-panel
        nodes={nodes}
      >
        <div data-preview-graph-canvas></div>
      </helix-graph>

      <helix-stage-panel
        label="About the wiki"
        slot="top-start"
      >
        <helix-text
          as="h2"
          scale="title"
        >
          Company wiki
        </helix-text>
        <helix-text scale="caption">Select a note to see what links to it</helix-text>
      </helix-stage-panel>

      <helix-stage-panel
        label="Notes"
        slot="end"
      >
        <helix-graph-notes for="wiki"></helix-graph-notes>
      </helix-stage-panel>
    </helix-stage>
  )
}
