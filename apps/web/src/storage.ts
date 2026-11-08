// The browser's storage, which private mode or a site setting can block.

/** localStorage, or null outside a browser or where it is blocked: the reason goes to the console. */
export function browserStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch (e) {
    console.warn('[proov] browser storage is blocked, so this browser does not remember choices:', e);
    return null;
  }
}
