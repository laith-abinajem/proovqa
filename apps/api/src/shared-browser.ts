// One browser for the requests of the API process (the flow recorder, the PDF printer): launched
// once even when two requests ask at the same moment, and launched again when the one it had has
// crashed or closed, so a dead browser is never handed out.

export interface Shared<T> {
  get(): Promise<T>;
  /** The browser it holds, if any, forgotten so the next get() launches a new one. */
  take(): Promise<T | null>;
}

export function sharedBrowser<T>(launch: () => Promise<T>, alive: (b: T) => boolean): Shared<T> {
  let current: Promise<T> | null = null;
  const fresh = () => (current = launch());
  return {
    get() {
      const held = current;
      if (!held) return fresh();
      // Whoever finds it dead or failed first launches the next one; the others wait for that one.
      return held.then(
        (b) => (alive(b) ? b : current === held ? fresh() : current!),
        () => (current === held ? fresh() : current!),
      );
    },
    async take() {
      const held = current;
      current = null;
      return held ? held.catch(() => null) : null;
    },
  };
}
