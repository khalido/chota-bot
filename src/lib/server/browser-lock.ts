/**
 * Process-wide mutex for the single shared agent-browser instance.
 *
 * Two things drive agent-browser: the print screenshot path
 * (`print/snapshot.ts`) and the Sentral SAML login (`tools/sentral-login.ts`).
 * They share one headless browser, so overlapping runs clobber each other —
 * a `/print` tapped on Telegram mid-login kills the login's page, and two
 * concurrent logins interleave commands. Everything that talks to
 * agent-browser goes through `withBrowser()` so only one flow runs at a time.
 */
import { makeLock } from './lock.ts';

export const withBrowser = makeLock();
