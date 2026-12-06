import './map.css'

const vans = [
  { lat: 30.2747, late: false, lng: -97.7404, name: 'Van 1' },
  { lat: 30.2672, late: false, lng: -97.7431, name: 'Van 2' },
  { lat: 30.2601, late: true, lng: -97.7385, name: 'Van 3' },
  { lat: 30.2652, late: false, lng: -97.7302, name: 'Van 4' },
  { lat: 30.2711, late: true, lng: -97.7516, name: 'Van 5' },
]

export function Example() {
  return (
    <helix-stage
      data-glass="liquid"
      presentation="auto"
    >
      {/* Preview frame: data-preview-map has the frame connect MapLibre and frame the vans clear of the panels; on your page, connectMap and the stage's helix-stage-insets event do. */}
      <helix-map
        credit-placement="bottom-end"
        data-preview-map
        fill
        label="Delivery vans in downtown Austin"
        material="glass"
      >
        <div data-preview-map-canvas></div>

        {vans.map((van) => (
          <helix-map-marker
            key={van.name}
            label={`${van.name}, ${van.late ? 'late' : 'on time'}`}
            lat={van.lat}
            lng={van.lng}
            tone={van.late ? 'warning' : 'success'}
          ></helix-map-marker>
        ))}

        <helix-text slot="attribution">© OpenStreetMap contributors</helix-text>
      </helix-map>

      <helix-stage-panel
        label="Fleet"
        material="glass"
        slot="top-start"
      >
        <helix-text
          as="h2"
          scale="title"
        >
          Downtown deliveries
        </helix-text>
        <helix-text scale="caption">5 vans on the road</helix-text>
      </helix-stage-panel>

      <helix-stage-panel
        className="vans"
        label="Vans"
        slot="start"
      >
        <ul>
          {vans.map((van) => (
            <li key={van.name}>
              <span>{van.name}</span>
              <helix-tag tone={van.late ? 'warning' : 'success'}>
                {van.late ? 'Late' : 'On time'}
              </helix-tag>
            </li>
          ))}
        </ul>
      </helix-stage-panel>

      <helix-stage-panel
        label="Status"
        material="glass"
        slot="bottom"
      >
        <helix-text scale="caption">Updated 2 minutes ago</helix-text>
      </helix-stage-panel>
    </helix-stage>
  )
}
