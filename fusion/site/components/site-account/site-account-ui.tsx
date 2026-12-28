'use client'

import { APP } from '@/utils/site/site'
import { ACCOUNT_LINKS, type Presence } from './site-account'
import styles from './site-account.module.css'

/** The account as the menus show it: whether the hint is set, what the app said, and the call that asks it. */
export interface Account {
  ask: () => void
  presence: Presence
  signedIn: boolean
}

/** Whether to draw the account: the hint is set, and the app has not answered that nobody is signed in. */
const shows = (account: Account) => account.signedIn && account.presence.state !== 'out'

/** The name and email, while they are known: two placeholder lines while the app is asked, so the block keeps its height. */
function Who({ presence }: { presence: Presence }) {
  if (presence.state === 'named') {
    const shown = presence.name ?? presence.email ?? ''
    return (
      <span className={styles.who}>
        <helix-avatar class={styles.avatar} name={shown} />
        <span className={styles.names}>
          <span className={styles.name}>{shown}</span>
          {presence.name && presence.email ? (
            <span className={styles.email}>{presence.email}</span>
          ) : null}
        </span>
      </span>
    )
  }
  if (presence.state === 'asking' || presence.state === 'unasked') {
    return (
      <span aria-hidden="true" className={styles.who}>
        <span className={`${styles.avatar} ${styles.placeholderAvatar}`} />
        <span className={styles.names}>
          <span className={`${styles.name} ${styles.placeholder}`} />
          <span className={`${styles.email} ${styles.placeholder} ${styles.placeholderEmail}`} />
        </span>
      </span>
    )
  }
  return null
}

/**
 * **The account at the top of the phone menu** (the owner's hybrid, December
 * 17, 2026): signed out, one Sign In row; signed in, the name and email and
 * then the account's four ways into the app as full rows, each a finger's
 * reach, under the name.
 */
export function AccountRows({ account }: { account: Account }) {
  if (!shows(account)) {
    return (
      <div className={styles.rows}>
        <a className={styles.signInRow} href={APP}>
          <span className={styles.signInMark}>
            <helix-icon name="sign-in"></helix-icon>
          </span>
          Sign In
        </a>
      </div>
    )
  }
  return (
    <div className={styles.rows}>
      <Who presence={account.presence} />
      <ul aria-label="Account" className={styles.links}>
        {ACCOUNT_LINKS.map((link) => (
          <li key={link.label}>
            <a href={link.href}>{link.label}</a>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * **The account on the bar** (owner item 22): signed out, the sign-in glyph,
 * named Sign In and with its tooltip; signed in, the person in a circle,
 * which opens the account's menu. The name is asked for as the pointer
 * reaches the button, so it is usually there as the menu opens.
 *
 * **The menu states its own density**, because the App Header is dense and a
 * menu opened from inside it inherits that: its rows were 26 pixels of
 * 12-pixel text beside the bar's other panels at 36 and 14 (the owner,
 * December 28, 2026). The button keeps the bar's.
 */
export function AccountButton({ account, className }: { account: Account; className?: string }) {
  if (!shows(account)) {
    return (
      <helix-tooltip class={className} content="Sign In" placement="bottom" slot="end">
        <a aria-label="Sign In" data-icon-link href={APP}>
          <helix-icon name="sign-in"></helix-icon>
        </a>
      </helix-tooltip>
    )
  }
  const { presence } = account
  const ways = ACCOUNT_LINKS.slice(0, -1)
  const signOut = ACCOUNT_LINKS.at(-1)
  const rows = ways.map((link) => (
    <helix-menu-item href={link.href} key={link.label}>
      {link.label}
    </helix-menu-item>
  ))
  return (
    <helix-menu
      class={`${className ?? ''} ${styles.menu}`}
      data-density="lg"
      label="Account"
      onhelix-before-open={account.ask}
      placement="bottom-end"
      slot="end"
    >
      <helix-icon-button
        data-density="sm"
        label="Account"
        onFocus={account.ask}
        onPointerDown={account.ask}
        onPointerEnter={account.ask}
        slot="trigger"
      >
        <helix-icon name="user-circle"></helix-icon>
      </helix-icon-button>
      {presence.state === 'unnamed' ? (
        rows
      ) : (
        <helix-menu-section>
          <span slot="heading">
            <Who presence={presence} />
          </span>
          {/* The person is no row, so a line sets them apart from the rows
              they name. Inside the section, so they stay its name. */}
          <helix-divider />
          {rows}
        </helix-menu-section>
      )}
      {/* Sign Out apart from the ways in, as it leaves rather than goes. */}
      <helix-divider />
      {signOut ? <helix-menu-item href={signOut.href}>{signOut.label}</helix-menu-item> : null}
    </helix-menu>
  )
}
