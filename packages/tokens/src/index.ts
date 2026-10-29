import tokens from './tokens.json' with { type: 'json' };

export { tokens };
export type Tokens = typeof tokens;
export type ThemeName = keyof Tokens['theme'];

/** Flatten the tokens into CSS custom properties for one theme (semantic + domain colours). */
export function toCssVars(theme: ThemeName): Record<string, string> {
  const t = tokens.theme[theme];
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(t)) vars[`--${kebab(k)}`] = v;
  for (const [k, v] of Object.entries(tokens.severity)) vars[`--severity-${k}`] = v;
  for (const [k, v] of Object.entries(tokens.verdict)) vars[`--verdict-${kebab(k)}`] = v;
  for (const [k, v] of Object.entries(tokens.status)) vars[`--status-${k}`] = v;
  for (const [k, v] of Object.entries(tokens.grade)) vars[`--grade-${k}`] = v;
  for (const [k, v] of Object.entries(tokens.radius)) vars[`--radius-${k}`] = v;
  for (const [k, v] of Object.entries(tokens.space)) vars[`--space-${k}`] = v;
  for (const [k, v] of Object.entries(tokens.font)) vars[`--font-${k}`] = v;
  return vars;
}

/** Render the full stylesheet: :root (dark) + a light override. */
export function toStylesheet(): string {
  const block = (sel: string, vars: Record<string, string>) =>
    `${sel}{\n${Object.entries(vars).map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n}`;
  return [
    '/* generated from tokens.json — do not edit by hand */',
    block(':root', toCssVars('dark')),
    block(':root[data-theme="light"]', toCssVars('light')),
    '@media (prefers-color-scheme: light){:root:not([data-theme="dark"]){' +
      Object.entries(toCssVars('light')).map(([k, v]) => `${k}:${v}`).join(';') +
      '}}',
  ].join('\n\n');
}

function kebab(s: string): string {
  return s.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
}
