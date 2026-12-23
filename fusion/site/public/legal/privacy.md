---
description: This site keeps five preferences in your browser, reads one cookie, uses no analytics, and keeps your email address only if you ask for outage emails.
kicker: Legal
path: /legal/privacy
title: Privacy Policy
updated: 2026-12-23
---

This page describes what the site does with your data. The site stores very
little, so the page is short.

## What You Type

The outage email form on the status page is the only place where something you
type into the site reaches us. The [contact](/contact) page gives our address as a
`mailto:` link, with a button that copies it. The link opens your own mail
client, and the message goes from you to us without passing through this site.

The sandbox sends us nothing. The code you write there runs in your browser
with an opaque origin, and it is never sent to a server. The
[terms](/legal/terms) explain how this works.

## Outage Emails

The [status](/status) page has the site's one form. If you ask for outage
emails, we keep your email address and when you confirmed it, and we use them
only to send you emails about incidents. Supabase stores the list, and Resend
sends the emails. If you do not confirm an address, we delete it after 3 days.

Every email has a link to unsubscribe, which deletes your address from our list
at once. Copies stay in our database backups for up to 7 days, and Resend keeps
each email it sent for 30 days. If an email to your address bounces, or you mark
one as spam, Resend also keeps your address on a list of addresses it no longer
sends to, until we remove it.

To stop someone using the form to flood an inbox, we also keep a coded form of
the email address and of the network address that asked, for 30 days. We cannot
read either address back from it.

## Five Preferences in Local Storage

The site stores up to five values in your browser's local storage:

| Key | What it holds |
| --- | --- |
| `fusion-color-mode` | Whether you chose light or dark |
| `fusion-api-tier` | Whether you prefer the styled or headless API tables |
| `fusion-sandbox-arrangement` | How you left the sandbox panes arranged |
| `fusion-motion` | Whether you turned motion off |
| `fusion-site-theme` | The theme you made for the site, if you made one |

That is the complete list. None of the keys identifies you, and none is sent
anywhere. You can read and delete all five in your browser's developer tools.
Clearing the site's data removes them, and you lose only these five
preferences.

**The site uses no session storage and no analytics.** It has no
tracking script from us or from anyone else, and no pixel, tag manager, or
advertising identifier. We do not know how many people visit.

## One Cookie Shows Your Account Menu

This site sets no cookies of its own. It reads one that the Fusion app sets.
While you are signed in at app.fusion.dev, the app keeps a cookie named
`fusion_signed_in` in your browser for fusion.dev, so that this site can show
your account menu in place of Sign In. The cookie holds the number 1 and does
not say who you are. It lasts up to 30 days, or until you sign out of every
account.

When you point at, select, or open the account menu, this site asks the app for
your name and email address and shows them to you in the menu. Your browser asks
the app directly, and this site does not keep the answer.

## Maps Load Pictures From Other Services

The streets, places, and names on the site's maps come from our own tile
server, `tiles.fusion.dev`, which our hosting provider runs. When that server
cannot be reached or turns a request away, your browser asks OpenFreeMap for the
same map instead.

The other pictures on the maps come from other services:

| What | From |
| --- | --- |
| Hills and contour lines | Terrain Tiles on Amazon Web Services |
| Aerial photographs | The U.S. Geological Survey |

Your browser asks these services directly, so each one receives your IP address
and which part of the map you are looking at. The weather radar comes through
our own server from the Iowa Environmental Mesonet, which sees our server and
not you. The map labels use the site's own fonts, so they add no font service.

## What Our Hosting Provider Records

A hosting provider serves the site. Like every web server, it records each
request: an IP address, a URL, a user agent, and a timestamp. We do not use
those logs to build profiles, and we have not turned on any product that would.
We mention the logs because they exist on infrastructure we do not control.

We keep one record of our own. When your browser blocks something that a page's
security rules do not allow, it tells us the path of the page, the web address
of the service it blocked, and the rule. The record does not say who you are.

The site serves its own fonts, so loading a page does not tell a font service
that you visited. The theme builder can also load a font stylesheet from an
address you give it. Your browser then asks that address for it, and so does the
browser of anyone who opens a link to that theme.

## Why the Policy Is Short

The site holds almost no data: five preferences in your browser, one cookie that
does not say who you are, and no analytics. We keep your email address only if
you ask for outage emails. What else leaves your device is what a page needs to
work, such as the map pictures above. A longer policy would claim rights over data we do not
hold.

If this changes, this page changes with it, and the previous wording stays in
the repository's history.

## Contact Us

Send questions, or a request to remove something, to the address on the
[contact](/contact) page.
