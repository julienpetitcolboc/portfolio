// Acceptance tests for issue #29: a stacked language bar with a legend, and a stable colour chip
// before the language of every recent repository. The tests build the static site from a throw-away
// copy of the project with a fixture in place of src/data/github-stats.json, without network.
//
// Markup contract (everything else is free):
//   #hc-github already holds the repositories and the figures of #16/#15.
//   <div data-github-language-bar role="img" aria-label="…">          one per page, only when every
//       <span data-github-language-segment="<name>"                    language has a valid #rrggbb colour
//             style="width: <share>%; background-color: #rrggbb"></span>   one per language, biggest first
//   [data-github-language="<name>"]                                   the legend item; it contains
//       [data-github-language-swatch="<name>" style="background-color: #rrggbb" aria-hidden="true">
//       the name, and the share, with "<1 %" below 1 %
//   [data-github-repo] [data-github-language-chip="<name>" style="background-color: #rrggbb"
//       aria-hidden="true"]                                            before the language name, same colour
//   The bar and the legend wrap or shrink to the viewport: no fixed width above 320 px.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const WORK = join(ROOT, '.tmp-acceptance-29');

const COLORS = {
  TypeScript: '#3178c6',
  Python: '#3572a5',
  Rust: '#dea584',
  Elixir: '#6e4a7e',
};

const FIXTURE = {
  updatedAt: '2026-11-30T11:07:49.521801Z',
  repos: [
    { name: 'alpha-board', description: '', language: 'TypeScript', updatedAt: '2026-11-28T12:00:00Z', url: 'https://github.com/julienpetitcolboc/alpha-board' },
    { name: 'beta-robot', description: '', language: 'Python', updatedAt: '2026-11-20T12:00:00Z', url: 'https://github.com/julienpetitcolboc/beta-robot' },
    { name: 'gamma-site', description: '', language: 'TypeScript', updatedAt: '2026-10-01T12:00:00Z', url: 'https://github.com/julienpetitcolboc/gamma-site' },
    { name: 'delta-vr', description: '', language: 'Rust', updatedAt: '2026-09-15T12:00:00Z', url: 'https://github.com/julienpetitcolboc/delta-vr' },
    { name: 'epsilon-tools', description: '', language: 'Elixir', updatedAt: '2026-08-10T12:00:00Z', url: 'https://github.com/julienpetitcolboc/epsilon-tools' },
    { name: 'zeta-old', description: '', language: 'Python', updatedAt: '2026-07-05T12:00:00Z', url: 'https://github.com/julienpetitcolboc/zeta-old' },
    { name: 'eta-hidden', description: '', language: 'TypeScript', updatedAt: '2026-06-01T12:00:00Z', url: 'https://github.com/julienpetitcolboc/eta-hidden' },
  ],
  totals: { commits: 254, activeDays: 21, projects: 6 },
  // Rust is 0.59 % and Elixir 0.05 %: the legend must say "<1 %", not a rounded 0 or 1.
  languages: { TypeScript: 9950, Python: 200, Rust: 60, Elixir: 5 },
  languageColors: COLORS,
  privateRepos: ['secret-private-repo'],
};

type Built = { ok: boolean; error: string; files: Map<string, string> };
const builds: Record<string, Built> = {};

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const build = (name: string, stats: object | undefined): Built => {
  const dir = join(WORK, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const entry of ['src', 'public', 'astro.config.mjs', 'tsconfig.json', 'package.json']) {
    cpSync(join(ROOT, entry), join(dir, entry), { recursive: true });
  }
  const file = join(dir, 'src/data/github-stats.json');
  rmSync(file, { force: true });
  if (stats !== undefined) writeFileSync(file, JSON.stringify(stats));

  // the build must not call the network
  const spy = join(WORK, 'no-network.mjs');
  writeFileSync(
    spy,
    "globalThis.fetch = () => Promise.reject(new Error('network is off'));\n",
  );
  let ok = true;
  let error = '';
  try {
    execFileSync('npx', ['astro', 'build'], {
      cwd: dir,
      stdio: 'pipe',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', NODE_OPTIONS: `--import=${spy}` },
    });
  } catch (caught) {
    ok = false;
    error = String((caught as { stderr?: Buffer }).stderr ?? caught);
  }
  const files = new Map<string, string>();
  if (ok && existsSync(join(dir, 'dist'))) {
    for (const path of walk(join(dir, 'dist'))) {
      if (/\.(html|css)$/.test(path)) files.set(path.slice(join(dir, 'dist').length), readFileSync(path, 'utf8'));
    }
  }
  return { ok, error, files };
};

beforeAll(() => {
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });
  builds.good = build('good', FIXTURE);
  builds.noLanguages = build('no-languages', { ...FIXTURE, languages: undefined, languageColors: undefined });
  builds.noColors = build('no-colors', { ...FIXTURE, languageColors: undefined });
  builds.badColors = build('bad-colors', { ...FIXTURE, languageColors: { ...COLORS, Rust: 'pink' } });
}, 300_000);

afterAll(() => rmSync(WORK, { recursive: true, force: true }));

const page = (built: Built, url: '/' | '/en/') => built.files.get(url + 'index.html') ?? '';

const section = (html: string) => {
  const open = html.search(/<section\b[^>]*\bid=["']hc-github["']/);
  if (open < 0) return null;
  const end = html.indexOf('</section>', open);
  return html.slice(open, end + '</section>'.length);
};

const sectionOf = (built: Built, url: '/' | '/en/') => {
  expect(built.ok, built.error.slice(-400)).toBe(true);
  const found = section(page(built, url));
  expect(found, `${url} has no #hc-github section`).not.toBeNull();
  return found!;
};

const goodSection = (url: '/' | '/en/') => sectionOf(builds.good!, url);

const plain = (html: string) =>
  html
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const attr = (attrs: string, name: string): string | null => {
  const match = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : null;
};

const style = (attrs: string, property: string): string | null => {
  const inline = attr(attrs, 'style') ?? '';
  for (const part of inline.split(';')) {
    const colon = part.indexOf(':');
    if (colon < 0) continue;
    if (part.slice(0, colon).trim().toLowerCase() === property) return part.slice(colon + 1).trim();
  }
  return null;
};

const hex = (attrs: string) => {
  const color = (style(attrs, 'background-color') ?? style(attrs, 'background') ?? '').trim();
  return /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : null;
};

const tagWith = (html: string, attribute: string, value?: string) => {
  const pattern = value
    ? `<([a-z][a-z0-9-]*)\\b([^>]*\\b${attribute}=["']${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*)>`
    : `<([a-z][a-z0-9-]*)\\b([^>]*\\b${attribute}(?=\\s|>|=)[^>]*)>`;
  const match = html.match(new RegExp(pattern, 'i'));
  return match ? { tag: match[1]!, attrs: match[2]!, raw: match[0] } : null;
};

const tagsWith = (html: string, attribute: string) =>
  [...html.matchAll(new RegExp(`<([a-z][a-z0-9-]*)\\b([^>]*\\b${attribute}(?=\\s|>|=)[^>]*)>`, 'gi'))].map((match) => ({
    tag: match[1]!,
    attrs: match[2]!,
    raw: match[0],
    start: match.index ?? 0,
  }));

const shares: [string, number][] = [
  ['TypeScript', 9950],
  ['Python', 200],
  ['Rust', 60],
  ['Elixir', 5],
];
const total = shares.reduce((sum, [, count]) => sum + count, 0);

type Rule = { selectors: string[]; body: string; media: string[] };
const parseCss = (source: string): Rule[] => {
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: Rule[] = [];
  const visit = (block: string, media: string[]) => {
    let index = 0;
    while (index < block.length) {
      const open = block.indexOf('{', index);
      if (open < 0) break;
      const head = block.slice(index, open).trim();
      let depth = 1;
      let cursor = open + 1;
      while (cursor < block.length && depth > 0) {
        if (block[cursor] === '{') depth++;
        else if (block[cursor] === '}') depth--;
        cursor++;
      }
      const body = block.slice(open + 1, cursor - 1);
      if (head.startsWith('@media') || head.startsWith('@supports') || head.startsWith('@layer')) {
        visit(body, [...media, head]);
      } else if (!head.startsWith('@')) {
        rules.push({ selectors: head.split(',').map((selector) => selector.trim()), body, media });
      }
      index = cursor;
    }
  };
  visit(clean, []);
  return rules;
};

const cssOf = (built: Built) =>
  [...built.files]
    .filter(([file]) => file.endsWith('.css'))
    .map(([, content]) => content)
    .join('\n') +
  [...built.files.values()]
    .flatMap((html) => [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]!))
    .join('\n');

const ruleMatching = (rules: Rule[], token: string) => rules.filter((rule) => rule.selectors.some((selector) => selector.includes(token)));

describe('#29 the languages become a stacked bar with a legend', () => {
  for (const [url, lang] of [['/', 'FR'], ['/en/', 'EN']] as const) {
    it(`${lang}: shows a bar with one proportional segment per language, biggest first`, () => {
      const s = goodSection(url);
      const bar = tagWith(s, 'data-github-language-bar');
      expect(bar, `${url}: no language bar`).not.toBeNull();
      expect(attr(bar!.attrs, 'role'), `${url}: the bar is not exposed as an image`).toBe('img');
      expect(attr(bar!.attrs, 'aria-label'), `${url}: the bar has no text alternative`).toBeTruthy();

      const segments = tagsWith(s, 'data-github-language-segment');
      expect(segments.map((segment) => attr(segment.attrs, 'data-github-language-segment'))).toEqual(
        shares.map(([name]) => name),
      );

      let sum = 0;
      for (const [name, count] of shares) {
        const segment = segments.find((item) => attr(item.attrs, 'data-github-language-segment') === name);
        expect(segment, `${url}: ${name} is missing from the bar`).toBeDefined();
        const width = Number((style(segment!.attrs, 'width') ?? '').replace('%', ''));
        expect(Number.isFinite(width), `${url}: ${name} has no width`).toBe(true);
        expect(width, `${url}: ${name} width is not proportional`).toBeCloseTo((count / total) * 100, 1);
        sum += width;
      }
      expect(sum, `${url}: the segments do not cover the bar`).toBeCloseTo(100, 0);
    });

    it(`${lang}: adds a colour swatch to every legend item and keeps "<1 %" for tiny shares`, () => {
      const s = goodSection(url);
      const items = tagsWith(s, 'data-github-language');
      expect(items.map((item) => attr(item.attrs, 'data-github-language'))).toEqual(shares.map(([name]) => name));

      for (const [name] of shares) {
        const swatch = tagWith(s, 'data-github-language-swatch', name);
        expect(swatch, `${url}: ${name} has no legend swatch`).not.toBeNull();
        expect(hex(swatch!.attrs), `${url}: ${name} has no valid colour`).toBe(COLORS[name as keyof typeof COLORS].toLowerCase());
        expect(attr(swatch!.attrs, 'aria-hidden'), `${url}: the ${name} swatch is announced`).toBe('true');
      }

      const legendText = (name: string) => {
        const at = s.indexOf(`data-github-language="${name}"`);
        expect(at, `${url}: ${name} missing from the legend`).toBeGreaterThanOrEqual(0);
        const open = s.lastIndexOf('<li', at);
        const close = s.indexOf('</li>', at);
        return plain(s.slice(open, close));
      };
      expect(legendText('Rust'), `${url}: Rust does not show "<1 %"`).toMatch(/<\s*1\s*%/);
      expect(legendText('Elixir'), `${url}: Elixir does not show "<1 %"`).toMatch(/<\s*1\s*%/);
      expect(legendText('TypeScript'), `${url}: TypeScript is shown as "<1 %"`).not.toMatch(/<\s*1\s*%/);
    });
  }
});

describe('#29 every recent repository shows its language colour chip', () => {
  for (const [url, lang] of [['/', 'FR'], ['/en/', 'EN']] as const) {
    it(`${lang}: puts a stable, bordered chip before the language name`, () => {
      const s = goodSection(url);
      const repos = tagsWith(s, 'data-github-repo');
      expect(repos).toHaveLength(6);

      for (const repo of repos) {
        const name = attr(repo.attrs, 'data-github-repo')!;
        const fixture = FIXTURE.repos.find((item) => item.name === name)!;
        if (!fixture.language) continue;

        const end = s.indexOf('</li>', repo.start);
        const block = s.slice(repo.start, end < 0 ? undefined : end);
        const chips = tagsWith(block, 'data-github-language-chip');
        const chip = chips.find((item) => attr(item.attrs, 'data-github-language-chip') === fixture.language);
        expect(chip, `${url}: ${name} has no chip for ${fixture.language}`).toBeDefined();
        expect(hex(chip!.attrs), `${url}: ${name} chip has no valid colour`).toBe(
          COLORS[fixture.language as keyof typeof COLORS].toLowerCase(),
        );
        expect(attr(chip!.attrs, 'aria-hidden'), `${url}: the ${name} chip is announced`).toBe('true');

        const afterChip = block.slice(chip!.start + chip!.raw.length);
        expect(plain(afterChip), `${url}: the ${name} chip does not precede the language`).toContain(fixture.language);
      }

      // the same language keeps the same colour in the bar, the legend and the repositories
      for (const [name, color] of Object.entries(COLORS)) {
        const segment = tagWith(s, 'data-github-language-segment', name);
        const swatch = tagWith(s, 'data-github-language-swatch', name);
        expect(hex(segment!.attrs), `${url}: bar colour for ${name}`).toBe(color.toLowerCase());
        expect(hex(swatch!.attrs), `${url}: legend colour for ${name}`).toBe(color.toLowerCase());
      }

      const rules = parseCss(cssOf(builds.good!));
      const chipRule = rules.find(
        (rule) =>
          rule.selectors.some((selector) => selector.includes('data-github-language-chip') || selector.includes('hc-github-chip')) &&
          /(?:^|;)\s*border(?:-width)?\s*:\s*(?!0\b|none\b)/i.test(rule.body),
      );
      expect(chipRule, `${url}: the chip has no visible edge in grayscale`).toBeDefined();
    });
  }
});

describe('#29 the bar and the legend stay inside a phone width', () => {
  it('caps their width and lets the legend wrap at 390 px and 320 px', () => {
    expect(builds.good!.ok, builds.good!.error.slice(-400)).toBe(true);
    const rules = parseCss(cssOf(builds.good!));
    const bar = ruleMatching(rules, 'hc-github-bar');
    const legend = ruleMatching(rules, 'hc-github-lang');
    expect(bar.length, 'the bar has no CSS').toBeGreaterThan(0);
    expect(legend.length, 'the legend has no CSS').toBeGreaterThan(0);

    expect(
      bar.some((rule) => /(?:^|;)\s*(?:max-)?width\s*:\s*100%/i.test(rule.body)),
      'the bar has no 100 % width cap',
    ).toBe(true);
    expect(
      legend.some((rule) => /flex-wrap\s*:\s*wrap/i.test(rule.body)),
      'the legend cannot wrap on a narrow phone',
    ).toBe(true);

    for (const rule of [...bar, ...legend]) {
      const width = rule.body.match(/(?:^|;)\s*(?:min-)?width\s*:\s*(\d+(?:\.\d+)?)px/i);
      if (width) expect(Number(width[1]), `${rule.selectors.join(', ')} is wider than 320 px`).toBeLessThanOrEqual(320);
    }
  });
});

describe('#29 missing data hides the bar without breaking the build', () => {
  it('hides the bar and the legend when there are no languages', () => {
    expect(builds.good!.ok, builds.good!.error.slice(-400)).toBe(true);
    expect(section(goodSection('/'))).not.toBeNull();
    expect(tagWith(goodSection('/'), 'data-github-language-bar'), 'the bar does not exist yet').not.toBeNull();

    const built = builds.noLanguages!;
    expect(built.ok, built.error.slice(-400)).toBe(true);
    const s = section(page(built, '/'));
    expect(s, 'the section disappeared completely').not.toBeNull();
    expect(tagWith(s!, 'data-github-language-bar'), 'the bar survived without languages').toBeNull();
    expect(s!.includes('data-github-language='), 'the legend survived without languages').toBe(false);
  });

  it('hides the bar when a language has no colour or an invalid one', () => {
    expect(builds.good!.ok, builds.good!.error.slice(-400)).toBe(true);
    expect(tagWith(goodSection('/'), 'data-github-language-bar'), 'the bar does not exist yet').not.toBeNull();

    for (const key of ['noColors', 'badColors'] as const) {
      const built = builds[key]!;
      expect(built.ok, built.error.slice(-400)).toBe(true);
      const s = page(built, '/');
      expect(s.length, `${key}: page not built`).toBeGreaterThan(1000);
      expect(tagWith(s, 'data-github-language-bar'), `${key}: the bar has no usable colours`).toBeNull();
    }
  });
});

describe('#29 no private repository reaches the page', () => {
  it('shows only the public repositories of the fixture and none of the private ones', () => {
    const s = goodSection('/');
    expect(tagWith(s, 'data-github-language-bar'), 'the bar does not exist yet').not.toBeNull();
    const names = tagsWith(s, 'data-github-repo').map((item) => attr(item.attrs, 'data-github-repo'));
    const publicNames = FIXTURE.repos.map((repo) => repo.name);
    for (const name of names) expect(publicNames, `unexpected repository ${name}`).toContain(name);
    expect(page(builds.good!, '/')).not.toContain('secret-private-repo');
  });
});
