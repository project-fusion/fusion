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
    <helix-stage presentation="auto">
      {/* Preview frame: data-preview-map has the frame connect MapLibre and frame the vans clear of the panels; on your page, connectMap and the stage's helix-stage-insets event do. */}
      <helix-map
        credit-placement="bottom-end"
        data-preview-map
        fill
        label="Delivery vans in downtown Austin"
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

        {/* The credit the default tiles ask for. Leave it out and connectMap writes it from the tiles. */}
        <helix-text slot="attribution">
          <a
            data-link="quiet"
            href="https://openfreemap.org"
          >
            OpenFreeMap
          </a>{' '}
          <a
            data-link="quiet"
            href="https://www.openmaptiles.org/"
          >
            © OpenMapTiles
          </a>{' '}
          Data from{' '}
          <a
            data-link="quiet"
            href="https://www.openstreetmap.org/copyright"
          >
            OpenStreetMap
          </a>
        </helix-text>
      </helix-map>

      <helix-stage-panel
        label="Fleet"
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
        slot="bottom"
      >
        <helix-text scale="caption">Updated at 9:41</helix-text>
      </helix-stage-panel>
    </helix-stage>
  )
}
