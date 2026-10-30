// Hash router: the API serves one HTML file, so routes live after "#".

import { useEffect, useState } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'new' }
  | { name: 'scans' }
  | { name: 'scan'; id: string; tab: string }
  | { name: 'issues' }
  | { name: 'sites' }
  | { name: 'monitors' }
  | { name: 'learning' }
  | { name: 'settings' }
  | { name: 'team' }
  | { name: 'plan' }
  | { name: 'account' }
  | { name: 'join' }
  | { name: 'signin' }
  | { name: 'signup' }
  | { name: 'forgot' }
  | { name: 'reset' }
  | { name: 'verify' }
  | { name: 'not-found'; path: string };

const UUID = /^[0-9a-f-]{36}$/i;

export function parseRoute(hash: string): Route {
  // "?f=<id>" after a route selects an item inside the screen; it is not part of the route.
  const path = hash.replace(/^#/, '').split('?')[0] || '/';
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0) return { name: 'home' };
  const [head, id, tab] = parts;
  switch (head) {
    case 'new':
      return { name: 'new' };
    case 'scans':
      return { name: 'scans' };
    case 'scan':
      return id && UUID.test(id) ? { name: 'scan', id, tab: tab ?? 'overview' } : { name: 'not-found', path };
    case 'issues':
      return { name: 'issues' };
    case 'sites':
    case 'projects':
      return { name: 'sites' };
    case 'monitors':
      return { name: 'monitors' };
    case 'learning':
    case 'patterns':
      return { name: 'learning' };
    case 'settings':
      return { name: 'settings' };
    case 'team':
      return { name: 'team' };
    case 'plan':
      return { name: 'plan' };
    case 'account':
      return { name: 'account' };
    case 'join':
      return { name: 'join' };
    case 'signin':
    case 'signup':
    case 'forgot':
    case 'reset':
    case 'verify':
      return { name: parts[0] as 'signin' | 'signup' | 'forgot' | 'reset' | 'verify' };
    default:
      return { name: 'not-found', path };
  }
}

export function href(r: Route): string {
  switch (r.name) {
    case 'home':
      return '#/';
    case 'scan':
      return `#/scan/${r.id}${r.tab && r.tab !== 'overview' ? `/${r.tab}` : ''}`;
    case 'not-found':
      return `#/${r.path}`;
    default:
      return `#/${r.name}`;
  }
}

export function navigate(r: Route): void {
  window.location.hash = href(r);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
