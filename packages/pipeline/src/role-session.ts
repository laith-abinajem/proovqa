// One test account's logged-in session during a scan: log in, find the pages only that account
// can see, and log in again when the site ends the session (at most MAX_RELOGINS times).
// The password stays inside this object for the length of the scan and is only ever typed into
// the login form by the auth kit. An account whose only sign-in is Google / Microsoft comes as a
// pasted session instead: it is checked, used as it is, and cannot be renewed by Proov.

import { checkSession, hasPasswordField, looksLikeSignIn, performLogin, samePage, type LoginInput, type LoginOutcome } from '@proov/auth-kit';
import { PHONE, type BrowserSession, type ContextOptions, type RenderedPage, type SessionState } from '@proov/browser';
import { crawlSite, sameSite, type CrawlResult, type LinkWords } from '@proov/crawler';
import { openStepSession, type FlowStep, type Pressed } from '@proov/replay';
import { loggedInUrlRisk } from '@proov/safety';
import type { ScoutBrowser, ScoutResult } from './scout.js';

type BrowserContext = Awaited<ReturnType<BrowserSession['newContext']>>;

/** The AI's way in again from a new login's session, in that login's own browser, asked to choose `place`; what it
 *  found, or null. */
export type Reenter = (browser: ScoutBrowser, state: SessionState, landing: string, place: string | undefined) => Promise<Pick<ScoutResult, 'entered' | 'steps' | 'picks' | 'state' | 'chose' | 'named'> | null>;

export const MAX_RELOGINS = 3;

export const RISK_REASON = {
  'ends-session': 'would log the test account out',
  'changes-data': 'looks like it changes data (cancel, delete, remove…)',
  'switches-account': 'would switch the account to another workspace or user',
} as const;

/** Why a link is not followed: one of the things describing it names another place. */
function linkAway(says: LinkWords, leadsAway: (said: string) => string | undefined): string | null {
  for (const said of [says.label, says.text, says.joined, ...says.more]) {
    const other = said ? leadsAway(said) : undefined;
    if (other) return `leads to "${other}", where Proov did not go in`;
  }
  return null;
}

/** How the account signs in: Proov logs in with a password, or uses a pasted session. */
export type RoleCredentials = { kind: 'password'; input: LoginInput } | { kind: 'session'; state: SessionState; checkUrl: string };

export class RoleSession {
  state: SessionState | null = null;
  outcome: LoginOutcome | null = null;
  relogins = 0;
  private generation = 0;
  private pending: Promise<boolean> | null = null;
  /** What stands between signing in and the app (a chooser, a popup): taken again after each new login, with
   *  the write permission and the refusals it was first taken with. */
  private wayIn: { steps: FlowStep[]; picks: number[]; place?: string; writes: boolean; refuse: (p: Pressed) => string | null; reenter?: Reenter } | null = null;

  constructor(
    readonly loginId: string,
    readonly role: string,
    private readonly creds: RoleCredentials,
    /** Every browser context of this account: private-address policy and the site's access headers. */
    private readonly ctxOpts: Pick<ContextOptions, 'allowPrivate' | 'siteHeaders'>,
    /** When Proov last logged in with this account, shared by every sign-in of it (an authenticator code is accepted
     *  once, whichever session used it). */
    readonly clock: { at: number } = { at: 0 },
  ) {}

  /** The address the account signs in at (password logins) or the page that proves the session. */
  private get entryUrl(): string {
    return this.creds.kind === 'password' ? this.creds.input.loginUrl : this.creds.checkUrl;
  }

  /** Changes every time a new login replaces the session. */
  get gen(): number {
    return this.generation;
  }

  private get formUrl(): string {
    return this.outcome?.formUrl ?? this.entryUrl;
  }

  /** The account's own name on the site, to notice it in another account's answers. */
  get accountName(): string | undefined {
    return this.creds.kind === 'password' ? this.creds.input.username : undefined;
  }

  /** Signs in with only a password: Proov can try a wrong one, and sign in again after logging out. */
  get signsInWithPassword(): boolean {
    return this.creds.kind === 'password' && !!this.creds.input.password && !this.creds.input.totp && !this.creds.input.mail;
  }

  /** Tries a wrong password once, in a context of its own; null when the account has no plain password login. */
  async tryWrongPassword(session: BrowserSession): Promise<LoginOutcome | null> {
    if (this.creds.kind !== 'password' || !this.signsInWithPassword) return null;
    const ctx = await session.newContext(this.ctxOpts);
    try {
      return await performLogin(ctx, { ...this.creds.input, password: `${this.creds.input.password}-wrong` });
    } finally {
      await ctx.close().catch(() => {});
    }
  }

  /** Runs `work` in a sign-in of its own, so what it does to that session leaves the scan's alone;
   *  `failed` when the account cannot sign in again. */
  async withFreshLogin<T, F>(session: BrowserSession, work: (ctx: BrowserContext) => Promise<T>, failed: F): Promise<T | F> {
    if (this.creds.kind !== 'password' || !this.signsInWithPassword) return failed;
    const ctx = await session.newContext(this.ctxOpts);
    try {
      const out = await performLogin(ctx, this.creds.input);
      return out.ok ? await work(ctx) : failed;
    } finally {
      await ctx.close().catch(() => {});
    }
  }

  /** Logs in once more on a phone (390 × 844, touch), in a context of its own that is then
   *  closed: the session the scan uses is kept. Password logins only (a pasted session has no
   *  login to try); null for those. */
  async loginOnPhone(session: BrowserSession): Promise<LoginOutcome | null> {
    const creds = this.creds;
    if (creds.kind !== 'password') return null;
    await this.nextCode();
    const ctx = await session.newContext({ ...this.ctxOpts, viewport: PHONE, mobile: true });
    try {
      return await performLogin(ctx, creds.input);
    } finally {
      this.clock.at = Date.now();
      await ctx.close().catch(() => {});
    }
  }

  private async attempt(session: BrowserSession): Promise<LoginOutcome> {
    const creds = this.creds;
    await this.nextCode();
    const ctx = await session.newContext({ ...this.ctxOpts, wayIn: true, ...(creds.kind === 'session' ? { storageState: creds.state } : {}) });
    try {
      // The code's clock starts once it was typed, whether or not the login worked: a slow login types it late.
      const out = creds.kind === 'password' ? await performLogin(ctx, creds.input).finally(() => (this.clock.at = Date.now())) : await checkSession(ctx, creds.checkUrl);
      if (out.ok) {
        // Logged in but not back inside: the session would test, and send data to, whatever the login reached.
        const back = await this.walkIn(session, ctx, out.landingUrl);
        if (back.lost) return { ...out, ok: false, message: `Logged in, but the way into the app no longer works: ${back.lost}` };
        this.state = back.state ?? (await ctx.storageState());
        this.generation++;
      }
      return out;
    } finally {
      await ctx.close().catch(() => {});
    }
  }

  /** Takes the way into the app again. When the steps as recorded no longer work (a card's date or count changed),
   *  the AI gets in once more from this login, into the same place only, and its steps are kept for the next login. */
  private async walkIn(session: BrowserSession, ctx: BrowserContext, landing: string): Promise<{ lost: string | null; state?: SessionState }> {
    const way = this.wayIn;
    if (!way?.steps.length) return { lost: null };
    const lost = await this.replayWayIn(ctx, landing, way);
    if (!lost || !way.reenter) return { lost };
    const again = await way.reenter(this.scoutBrowser(session, way.refuse), await ctx.storageState(), landing, way.place);
    // Into the place the first way in chose, confirmed by the page's words; with no choice then, with none now.
    const samePlace = way.place ? !!again?.chose && again.named === true : !again?.chose;
    if (!again?.entered || !again.state || !samePlace) return { lost: again?.entered && !samePlace ? `${lost} The AI found a way in, but ${way.place ? `not into "${way.place}"` : `only by choosing "${again.chose}", which the first way in did not choose`}.` : lost };
    this.wayIn = { ...way, steps: again.steps, picks: again.picks };
    console.warn(`[login] the AI found the way into the app as "${this.role}" again${way.place ? `, into "${way.place}"` : ''}`);
    return { lost: null, state: again.state };
  }

  /** The recorded steps once more; why they no longer get in, or null. A popup shown once may be gone the second time
   *  and is skipped; a choice that is gone is not. */
  private async replayWayIn(ctx: BrowserContext, landing: string, way: NonNullable<RoleSession['wayIn']>): Promise<string | null> {
    const live = await openStepSession(ctx, landing, { allowWrites: way.writes, refuse: way.refuse });
    if ('problem' in live) return live.problem;
    try {
      for (const [i, step] of way.steps.entries()) {
        const r = await live.run(step);
        if (r.ok || (live.lastStep().missing && !way.picks.includes(i))) continue;
        console.warn(`[login] the way into the app as "${this.role}" no longer works as recorded: ${r.problem}`);
        return r.problem;
      }
      return null;
    } finally {
      await live.close();
    }
  }

  /** Scout found the way in: from now on this account starts inside the app. */
  enteredApp(scouted: Pick<ScoutResult, 'steps' | 'state' | 'landing' | 'picks' | 'chose'>, again: { writes: boolean; refuse: (p: Pressed) => string | null; reenter?: Reenter }): void {
    this.wayIn = { steps: scouted.steps, picks: scouted.picks, ...(scouted.chose ? { place: scouted.chose } : {}), ...again };
    if (scouted.state) this.state = scouted.state;
    if (this.outcome && scouted.landing) this.outcome = { ...this.outcome, landingUrl: scouted.landing };
  }

  /** The same account signed in afresh, with nothing of this session's way in: for going into another of its places.
   *  Null for a pasted session, which Proov cannot sign in again. */
  fresh(): RoleSession | null {
    return this.creds.kind === 'password' ? new RoleSession(this.loginId, this.role, this.creds, this.ctxOpts, this.clock) : null;
  }

  /** An account with an authenticator code waits for the next code when the last one may still be current. */
  private async nextCode(): Promise<void> {
    if (this.creds.kind !== 'password' || !this.creds.input.totp) return;
    const wait = 31_000 - (Date.now() - this.clock.at);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }

  /** Live pages with this account's session, each in a browser session of its own, for Scout. */
  scoutBrowser(session: BrowserSession, refuse: (p: Pressed) => string | null): ScoutBrowser {
    return {
      open: async (url, o) => {
        const state = o.state ?? this.state;
        const ctx = await session.newContext({ ...this.ctxOpts, ...(state ? { storageState: state } : {}), ...(o.entering ? { wayIn: true } : {}) });
        const more = o.refuse;
        const live = await openStepSession(ctx, url, { allowWrites: o.writes, refuse: more ? (p) => refuse(p) ?? more(p) : refuse, readPicks: o.entering === true });
        if ('problem' in live) {
          await ctx.close().catch(() => {});
          return live;
        }
        return {
          live,
          state: () => ctx.storageState(),
          close: async () => {
            await live.close();
            await ctx.close().catch(() => {});
          },
        };
      },
    };
  }

  async login(session: BrowserSession): Promise<LoginOutcome> {
    this.outcome = await this.attempt(session);
    return this.outcome;
  }

  /** Log in again after the site ended the session. Callers pass the generation they used, so
   *  several pages that notice the same logout share one new login. */
  async relogin(session: BrowserSession, seenGen: number): Promise<boolean> {
    if (this.generation !== seenGen) return !!this.state;
    if (this.pending) return this.pending;
    // A pasted session cannot be renewed by Proov: when it ends, the owner pastes a new one.
    if (this.creds.kind === 'session' || this.relogins >= MAX_RELOGINS) return false;
    this.relogins++;
    this.pending = this.attempt(session)
      .then((out) => out.ok)
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }

  /** True when a page that should be logged in ended on the login form instead. `before` is
   *  the same page's HTML when it was known to be logged in (a page that has its own password
   *  field, like "change password", is then not mistaken for a logout). */
  isLoggedOut(finalUrl: string, html?: string, before?: string, requested?: string): boolean {
    if (before !== undefined && !!html && hasPasswordField(html) && !hasPasswordField(before)) return true;
    if (this.creds.kind === 'session') {
      // No login form of our own to compare with: a redirect to a sign-in page means it ended.
      return (!requested || !samePage(finalUrl, requested)) && looksLikeSignIn(finalUrl);
    }
    const atForm = samePage(finalUrl, this.formUrl) || samePage(finalUrl, this.creds.input.loginUrl);
    if (atForm) {
      // The login form and the logged-in start page can share an address ("/"): there, only a
      // showing password field means logged out.
      const formIsStart = !!this.outcome && samePage(this.outcome.landingUrl, this.formUrl);
      return formIsStart ? hasPasswordField(html ?? '') : true;
    }
    return false;
  }

  /** Log in `n` times at once, each in its own browser context, for the many-users test. A
   *  plain password login really runs `n` times in parallel; an account with two-step login,
   *  email codes or a pasted session logs in once and that session is shared (a code cannot be
   *  used several times at once). The open contexts are returned; the caller closes them. */
  async loginMany(session: BrowserSession, n: number): Promise<{ contexts: BrowserContext[]; logins: { ok: boolean; ms: number }[]; shared: boolean }> {
    const creds = this.creds;
    if (creds.kind === 'password' && !creds.input.totp && !creds.input.mail) {
      const runs = await Promise.all(
        Array.from({ length: n }, async () => {
          const ctx = await session.newContext(this.ctxOpts);
          const t0 = Date.now();
          const out = await performLogin(ctx, creds.input).catch((): LoginOutcome => ({ ok: false, landingUrl: '', message: 'the login could not run', ms: 0 }));
          const ms = Date.now() - t0;
          // The steps as last recorded: a login that needed the AI to get in again has already kept its new steps.
          const ok = out.ok && (!this.wayIn?.steps.length || !(await this.replayWayIn(ctx, out.landingUrl, this.wayIn)));
          if (!ok) await ctx.close().catch(() => {});
          return { ctx: ok ? ctx : null, ok, ms };
        }),
      );
      return { contexts: runs.flatMap((r) => (r.ctx ? [r.ctx] : [])), logins: runs.map(({ ok, ms }) => ({ ok, ms })), shared: false };
    }
    if (!this.state) return { contexts: [], logins: [], shared: true };
    const state = this.state;
    const contexts = await Promise.all(Array.from({ length: n }, () => session.newContext({ ...this.ctxOpts, storageState: state })));
    return { contexts, logins: [], shared: true };
  }

  /** Is the session still logged in? (Loads the page the login landed on.) */
  async alive(session: BrowserSession, ctx: BrowserContext): Promise<boolean> {
    const landing = this.outcome?.landingUrl ?? this.entryUrl;
    const r = await session.render(ctx, landing);
    return r.status > 0 && !this.isLoggedOut(r.finalUrl, r.body ?? '', undefined, landing);
  }

  /** Crawl the site as this account. Pages for which `isPublic` is true were already tested as
   *  a visitor; they are visited last (and left out of the result by the caller). */
  async discover(
    session: BrowserSession,
    o: {
      startUrl: string;
      /** Open this address only (the scan's "This page" size), not the page after logging in. */
      only?: string;
      maxPages: number;
      userAgent: string;
      isPublic: (url: string) => boolean;
      /** Addresses found by acting on the app, which no link leads to. */
      alsoOpen?: string[];
      onProgress?: (done: number, total: number) => void;
      /** For robots.txt: adds the site's access headers. */
      fetchImpl?: typeof fetch;
      /** The other place words lead to (scout.ts leadsTo): a link whose label, words, tooltip or inner label names
       *  one is not followed. */
      leadsAway?: (said: string) => string | undefined;
    },
  ): Promise<{ crawl: CrawlResult; start: string; offSite: boolean }> {
    if (!this.state || !this.outcome) throw new Error('discover() before a successful login');
    const landing = this.outcome.landingUrl;
    const offSite = !sameSite(landing, o.startUrl);
    const start = o.only ?? (offSite ? o.startUrl : landing);
    const contexts: BrowserContext[] = [];
    const fresh = async () => {
      const c = await session.newContext({ ...this.ctxOpts, storageState: this.state! });
      contexts.push(c);
      return c;
    };
    let ctx = await fresh();
    let ctxGen = this.generation;
    const fetchPage = async (url: string): Promise<RenderedPage> => {
      let r = await session.render(ctx, url);
      if (!r.body || !this.isLoggedOut(r.finalUrl, r.body, undefined, url)) return r;
      // Ended on the login form: this account may not open the page, or the session ended.
      const seen = ctxGen;
      if (await this.alive(session, ctx)) return r;
      if (!(await this.relogin(session, seen))) return r;
      if (ctxGen !== this.generation) {
        ctx = await fresh();
        ctxGen = this.generation;
      }
      r = await session.render(ctx, url);
      return r;
    };
    try {
      const crawl = await crawlSite(start, {
        maxPages: o.maxPages,
        userAgent: o.userAgent,
        fetchPage,
        sitemaps: false,
        maxExternalChecks: 0,
        extraStarts: offSite || o.only ? [] : [o.startUrl, ...(o.alsoOpen ?? [])],
        ...(o.fetchImpl ? { fetchImpl: o.fetchImpl } : {}),
        skipUrl: (u) => {
          const risk = loggedInUrlRisk(u);
          if (risk) return RISK_REASON[risk];
          if (this.creds.kind === 'session') return looksLikeSignIn(u) ? 'is a sign-in page' : null;
          return samePage(u, this.formUrl) || samePage(u, this.creds.input.loginUrl) ? 'is the login page' : null;
        },
        ...(o.leadsAway ? { skipLink: (_u: string, says: LinkWords) => linkAway(says, o.leadsAway!) } : {}),
        prefer: (u) => !o.isPublic(u),
        ...(o.onProgress ? { onProgress: (d: number, t: number) => o.onProgress!(d, t) } : {}),
      });
      return { crawl, start, offSite };
    } finally {
      await Promise.all(contexts.map((c) => c.close().catch(() => {})));
    }
  }
}
