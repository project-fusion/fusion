import { NotFoundBody } from '@/components/trouble/trouble'
import { SITE } from '@/utils/site/site'

/** The 404 for a name under fusion.dev that nothing serves: its links go to the site. */
export default function UnknownHostNotFound() {
  return <NotFoundBody home={SITE} />
}
