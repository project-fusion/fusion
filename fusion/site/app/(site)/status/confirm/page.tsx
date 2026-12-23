import { pageMetadata } from '@/utils/metadata/metadata'
import { LinkAction } from '../link-action'

export const metadata = {
  ...pageMetadata({
    description: 'Confirm an email address for outage emails.',
    path: '/status/confirm',
    title: 'Confirm Your Email',
  }),
  robots: { index: false },
}

const status = (
  <a data-button="outlined" href="/status">
    Open Status Page
  </a>
)

export default function Page() {
  return (
    <LinkAction
      ask={{
        line: 'We will email you when a Fusion service has an outage.',
        title: 'Confirm Your Email',
      }}
      button="Confirm Email"
      done={{
        action: status,
        line: 'We will email you when an incident starts, at each update, and when it ends.',
        title: 'Your Email Is Confirmed',
      }}
      gone={{
        action: status,
        line: 'A link works for 3 days, and only the newest one works. Ask for another on the status page.',
        title: 'This Link No Longer Works',
      }}
      route="confirm"
    />
  )
}
