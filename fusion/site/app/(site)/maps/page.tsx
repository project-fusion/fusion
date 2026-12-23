import Link from 'next/link'
import { Band, band } from '@/components/band/band'
import { Claim } from '@/components/claim/claim'
import { Eyebrow } from '@/components/eyebrow/eyebrow'
import { Lede } from '@/components/lede/lede'
import { SectionTitle } from '@/components/section-title/section-title'
import { Snippet } from '@/components/snippet/snippet'
import { GOOGLE_FACES } from '@/content/faces/faces.generated'
import { HERO_VIEWS, type HeroView, STANDS, trimOf } from '@/content/maps/hero'
import {
  ELEVATION,
  MAP_BASICS,
  MAP_FEATURES,
  MAP_INSTALL,
  MAP_LAYERS,
  MAP_PILLARS,
  MAP_STACK,
  MAPS,
  type MapFeature,
  RADAR,
} from '@/content/maps/maps'
import { WALK } from '@/content/maps/routes'
import { stageAppearance } from '@/content/verticals/verticals'
import { snapshotOf } from '@/utils/map-snapshot/map-snapshot'
import { withWalk } from '@/utils/map-snapshot/with-walk'
import { pageMetadata } from '@/utils/metadata/metadata'
import { propertiesOf, sentIntent } from '@/utils/scope-theme/scope-theme'
import { type Params, queryFrom, settingsFrom } from '@/utils/theme-defaults/theme-defaults'
import { serverTheme } from '@/utils/theme-engine/theme-engine.server'
import styles from './maps.module.css'
import { MapsHero } from './maps-hero'
import { MapsPoints } from './maps-points'
import { MapsRadar } from './maps-radar'
import { MapsTerrain } from './maps-terrain'

/** The points layer as a page writes it, which the demo beside it is. */
const POINTS_MARKUP = `<helix-map label="Food and drink in Austin">
  <div id="map"></div>
  <helix-map-points
    label="Food and drink"
    src="/maps/austin-food-and-drink.geojson"
    cluster
  ></helix-map-points>
</helix-map>`

/** The ground layers as a page writes them, which the Yosemite demo beside it is, less its imagery. */
const TERRAIN_MARKUP = `<helix-map
  controls="zoom compass tilt layers fullscreen"
>
  <div id="map"></div>
  <helix-map-landcover></helix-map-landcover>
  <helix-map-terrain
    src="${ELEVATION.src}"
    raised
  ></helix-map-terrain>
  <helix-map-contours
    src="${ELEVATION.src}"
    unit="feet"
  ></helix-map-contours>
</helix-map>`

/** The radar layer as a page writes it, which the radar demo beside it is. */
const RADAR_MARKUP = `<helix-map
  label="Weather radar over the United States"
>
  <div id="map"></div>
  <helix-map-raster
    label="Weather radar"
    attribution="${RADAR.attribution}"
    max-zoom="${RADAR.maxZoom}"
    frames="
${RADAR.frames.map((one) => `      ${one}`).join('\n')}
    "
  ></helix-map-raster>
</helix-map>`

/**
 * A band's cells, two or three to a row on a wide card: each thing's name, what it does,
 * and what you write for it, set as code.
 */
function Features({ features }: { features: readonly MapFeature[] }) {
  return (
    <div className={styles.mapsFeatures} data-thirds={features.length % 3 === 0 ? '' : undefined}>
      {features.map((feature) => (
        <helix-flex class={styles.mapsFeature} direction="column" gap="sm" key={feature.title}>
          <Claim>{feature.title}</Claim>
          <helix-text emphasis="muted">{feature.body}</helix-text>
          <helix-flex gap="xs" wrap>
            {feature.elements.map((element) => (
              <code className={styles.mapsElement} key={element}>
                {element}
              </code>
            ))}
          </helix-flex>
        </helix-flex>
      ))}
    </div>
  )
}

/** A hero picture with the walk through its places drawn on it. */
const walked = (picture: string, { view }: HeroView): string =>
  withWalk(picture, view, WALK.path, STANDS)

export const metadata = pageMetadata({
  description: MAPS.lede,
  path: '/maps',
  title: MAPS.title,
})

/**
 * Maps, a part of Helix at a real address under it.
 *
 * **A page rather than a component's example**, because what is being shown
 * is more than a component: a frame, a connector, a style, the layers inside
 * it, and tiles later. `/design/components/map` stays the frame's reference.
 *
 * **Sold, then shown, then handed over.** Under the live map: what a map gets
 * from Helix, the one thing a marker cannot do shown running, what a map can
 * hold, the ground under it shown running, the layers you add, the weather
 * shown running, what every map draws, how to start one of your own, and last
 * how it is built, the
 * stack each of those rests on. The bands and their field are the landing
 * page's, so Maps reads as a part of the same site rather than a tool page.
 */
export default async function Page({ searchParams }: { searchParams: Promise<Params> }) {
  const [, pillars, points, features, terrain, layers, radar, basics, started, stack] = MAPS.blocks
  /* **A theme the builder sent, derived here so it is in the first paint.**
     The link carries the builder's own query, read by the builder's own
     `settingsFrom`, so every value is validated the same way and falls back
     on its own. Written back out by `queryFrom`, which keeps only departures
     from what ships: a link that carried nothing a theme is made of, or only
     values it refused, is a page with no sent theme rather than one showing
     the shipped defaults as though somebody had chosen them. */
  const settings = settingsFrom(await searchParams, GOOGLE_FACES)
  const query = queryFrom(settings)
  const sent = query ? { query, settings } : undefined
  const painted = sent
    ? propertiesOf(
        (await serverTheme()).derive(
          sentIntent(settings, settings.scheme === 'site' ? 'light' : settings.scheme),
        ),
      )
    : undefined
  const [narrow, middle, wide] = await Promise.all(
    ([HERO_VIEWS.narrow, HERO_VIEWS.middle, HERO_VIEWS.wide] as const).map((one) =>
      snapshotOf(one.view, trimOf(one)),
    ),
  )
  const credit = [wide, middle, narrow].find((one) => one?.credit.length)?.credit ?? []
  return (
    <>
      <MapsHero
        credit={credit}
        painted={painted}
        pictures={
          narrow?.picture && middle?.picture && wide?.picture
            ? {
                middle: walked(middle.picture, HERO_VIEWS.middle),
                narrow: walked(narrow.picture, HERO_VIEWS.narrow),
                wide: walked(wide.picture, HERO_VIEWS.wide),
              }
            : undefined
        }
        sent={sent}
      />
      {/* **One field behind every band**, the landing page's, so the glass
          the cards are made of has something to show through it. */}
      <div className={styles.mapsField}>
        <helix-aura
          class={styles.mapsAura}
          data-layer
          gain={1.05}
          pattern="flow"
          scale={3}
          speed={0.5}
          terminus={0.5625}
        ></helix-aura>

        <Band>
          <helix-flex class={band.bandSection} direction="column" gap="md">
            <Eyebrow>{pillars?.kicker}</Eyebrow>
            <SectionTitle>{pillars?.title}</SectionTitle>
          </helix-flex>
          <div className={band.bandRow}>
            {MAP_PILLARS.map((pillar) => (
              <helix-flex class={band.bandCell} direction="column" gap="md" key={pillar.name}>
                <Eyebrow>{pillar.name}</Eyebrow>
                <Claim>{pillar.claim}</Claim>
                <ul className={styles.mapsFacts}>
                  {pillar.facts.map((fact) => (
                    <li key={fact}>{fact}</li>
                  ))}
                </ul>
              </helix-flex>
            ))}
          </div>
        </Band>

        {/* **The one thing a marker cannot do, running.** Thousands of places
            are a layer the renderer draws, and the demo is the real layer on
            the real data beside the markup it takes. */}
        <Band shell="plain" wide>
          <div className={band.bandSplit}>
            <helix-flex class={band.bandSection} direction="column" gap="md">
              <Eyebrow>{points?.kicker}</Eyebrow>
              <SectionTitle>{points?.title}</SectionTitle>
              <Lede>{points?.body?.[0]}</Lede>
            </helix-flex>
            <div className={`${band.bandSection} ${band.bandShown}`}>
              <MapsPoints credit={credit} />
            </div>
            <helix-flex class={`${band.bandSection} ${band.bandCode}`} direction="column" gap="md">
              <Snippet code={POINTS_MARKUP} label="The markup" language="html" wrap />
            </helix-flex>
          </div>
        </Band>

        <Band>
          <helix-flex class={band.bandSection} direction="column" gap="md">
            <Eyebrow>{features?.kicker}</Eyebrow>
            <SectionTitle>{features?.title}</SectionTitle>
            <Lede>{features?.body?.[0]}</Lede>
          </helix-flex>
          <Features features={MAP_FEATURES} />
        </Band>

        {/* **The ground, running**: the layers under the places, raised and
            tilted on a valley whose walls show them, beside the markup. */}
        <Band shell="plain" wide>
          <div className={band.bandSplit}>
            <helix-flex class={band.bandSection} direction="column" gap="md">
              <Eyebrow>{terrain?.kicker}</Eyebrow>
              <SectionTitle>{terrain?.title}</SectionTitle>
              <Lede>{terrain?.body?.[0]}</Lede>
            </helix-flex>
            <div className={`${band.bandSection} ${band.bandShown}`}>
              <MapsTerrain />
            </div>
            <helix-flex class={`${band.bandSection} ${band.bandCode}`} direction="column" gap="md">
              <Snippet code={TERRAIN_MARKUP} label="The markup" language="html" wrap />
            </helix-flex>
          </div>
        </Band>

        <Band>
          <helix-flex class={band.bandSection} direction="column" gap="md">
            <Eyebrow>{layers?.kicker}</Eyebrow>
            <SectionTitle>{layers?.title}</SectionTitle>
            <Lede>{layers?.body?.[0]}</Lede>
          </helix-flex>
          <Features features={MAP_LAYERS} />
        </Band>

        {/* **The weather, running**: the radar the last layer card names, on
            the live frames, and the button that plays it. */}
        <Band shell="plain" wide>
          <div className={band.bandSplit}>
            <helix-flex class={band.bandSection} direction="column" gap="md">
              <Eyebrow>{radar?.kicker}</Eyebrow>
              <SectionTitle>{radar?.title}</SectionTitle>
              <Lede>{radar?.body?.[0]}</Lede>
            </helix-flex>
            <div className={`${band.bandSection} ${band.bandShown}`}>
              <MapsRadar />
            </div>
            <helix-flex class={`${band.bandSection} ${band.bandCode}`} direction="column" gap="md">
              <Snippet code={RADAR_MARKUP} label="The markup" language="html" wrap />
              <helix-text emphasis="muted" scale="caption">
                {radar?.body?.[1]}
              </helix-text>
            </helix-flex>
          </div>
        </Band>

        <Band>
          <helix-flex class={band.bandSection} direction="column" gap="md">
            <Eyebrow>{basics?.kicker}</Eyebrow>
            <SectionTitle>{basics?.title}</SectionTitle>
            <Lede>{basics?.body?.[0]}</Lede>
          </helix-flex>
          <Features features={MAP_BASICS} />
        </Band>
      </div>
      {/* **A second field for the second half**, the way the landing page
          lights its closing bands: one canvas the length of five bands faded
          to flat black by the fourth. */}
      <div className={styles.mapsField}>
        <helix-aura
          class={styles.mapsAura}
          data-layer
          gain={1.05}
          pattern="flow"
          scale={2.5}
          speed={0.5}
          terminus={0.5625}
        ></helix-aura>

        <Band>
          <helix-flex class={band.bandSection} direction="column" gap="md">
            <Eyebrow>{stack?.kicker}</Eyebrow>
            <SectionTitle>{stack?.title}</SectionTitle>
            <Lede>{stack?.body?.[0]}</Lede>
          </helix-flex>
          {/* **The layers as rows, top to bottom**, ruled as the features
              above are rather than boxed apart, since they are one stack:
              what the layer is and its name, what it does, and where it
              stands, or whose it is where it is not ours. */}
          <ol className={styles.mapsStack}>
            {MAP_STACK.map((layer) => (
              <li
                className={styles.mapsLayer}
                data-owned={layer.owner ? 'false' : 'true'}
                key={layer.title}
              >
                <helix-flex direction="column" gap="xs">
                  <Eyebrow>{layer.role}</Eyebrow>
                  <Claim>{layer.title}</Claim>
                </helix-flex>
                <helix-text emphasis="muted">{layer.body}</helix-text>
                <helix-tag
                  class={styles.mapsLayerStage}
                  tone={layer.stage ? stageAppearance(layer.stage) : 'neutral'}
                >
                  {layer.stage ?? layer.owner}
                </helix-tag>
              </li>
            ))}
          </ol>
        </Band>

        {/* **The install command, last, as the page's close**, and the guide
            for everything after it. The guide is the one place the setup code
            lives, so the page and the docs cannot drift apart. */}
        <Band id="get-started">
          <helix-flex
            class={`${band.bandSection} ${styles.mapsStarted}`}
            direction="column"
            gap="md"
          >
            <Eyebrow>{started?.kicker}</Eyebrow>
            <SectionTitle>{started?.title}</SectionTitle>
            <Lede>{started?.body?.[0]}</Lede>
            <div className={styles.mapsInstall}>
              <Snippet code={MAP_INSTALL} label="Install" language="sh" wrap />
            </div>
            <helix-flex class="siteActions" data-density="lg">
              <Link data-button="solid" data-button-tone="primary" href="/design/docs/maps">
                Read the Maps Guide
              </Link>
            </helix-flex>
          </helix-flex>
        </Band>
      </div>
    </>
  )
}
