import { Band } from '@/components/band/band'
import { Lede } from '@/components/lede/lede'
import { SectionTitle } from '@/components/section-title/section-title'
import { BUILD, EXAMPLES } from '@/content/landing/build-examples'
import { LeadershipChart, MemoryChart } from './charts'
import { ExamplePicker } from './example-picker'
import { PlacesMap } from './places-map'

/**
 * What a product can be built from: a map, a leadership chart, and a memory
 * chart, each live, one shown at a time.
 */
export function BuildSection() {
  return (
    <Band id="build">
      <ExamplePicker
        examples={EXAMPLES}
        head={
          <>
            <SectionTitle>{BUILD.title}</SectionTitle>
            <Lede>{BUILD.lede}</Lede>
          </>
        }
      >
        <PlacesMap />
        <LeadershipChart />
        <MemoryChart />
      </ExamplePicker>
    </Band>
  )
}
