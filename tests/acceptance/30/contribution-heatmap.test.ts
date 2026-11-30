// Acceptance tests for issue #30: a 12-month contribution heatmap (53 weeks × 7 days) built from
// anonymous daily counts, with empty days, proportional intensity, a screen-reader summary and a
// label per day. The tests build the static site from a throw-away copy of the project with a
// fixture in place of src/data/github-stats.json, without network.
//
// Markup contract (everything else is free):
//   inside #hc-github: [data-github-heatmap]
//     [data-github-heatmap-summary] with [data-github-heatmap-total] (text), 
//       [data-github-heatmap-active-days] (text), and <time data-github-heatmap-start|end
//       datetime="YYYY-MM-DD"> for the period
//     53 [data-github-week], each with 7 [data-github-day="YYYY-MM-DD"] cells
//     each cell: role="img", aria-label with the date and the count (or "no contribution"),
//       data-level="0..4" (0 empty, 1..4 proportional to the count, max = 4), data-count="<n>"
//   The window is the 371 days ending on the latest valid daily date, oldest first.
//   data.daily = { "YYYY-MM-DD": non-negative integer } counts public + private commits,
//   anonymously: no repository name may appear with a day.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const WORK = join(ROOT, '.tmp-acceptance-30');
const END = '2026-11-30';
const FIRST = '2025-11-25';
const DAY = 24 * 60 * 60 * 1000;

const DAILY = {
  '2026-11-30': 16,
  '2026-11-29': 8,
  '2026-11-28': 4,
  '2026-11-27': 2,
  '2026-11-26': 1,
  '2026-11-25': 0,
  '2026-01-15': 4,
};

const FIXTURE = {
  updatedAt: '2026-11-30T11:07:49.521801Z',
  repos: [
    { name: 'alpha-board', description: '', language: 'TypeScript', updatedAt: '2026-11-28T12:00:00Z', url: 'https://github.com/julienpetitcolboc/alpha-board' },
    { name: 'beta-robot', description: '', language: 'Python', updatedAt: '2026-11-20T12:00:00Z', url: 'https://github.com/julienpetitcolboc/beta-robot' },
  ],
  totals: { commits: 254, activeDays: 21, projects: 6 },
  languages: { TypeScript: 100, Python: 50 },
  languageColors: { TypeScript: '#3178c6', Python: '#3572a5' },
  daily: DAILY,
  privateRepos: ['secret-private-repo'],
};

const TOTAL = 35;
const ACTIVE = 6;
const LEVELS: [string, number][] = [
  ['2026-11-30', 4],
  ['2026-11-29', 3],
  ['2026-11-28', 2],
  ['2026-11-27', 1],
  ['2026-11-26', 1],
  ['2026-11-25', 0],
  ['2026-01-15', 2],
];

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

  const spy = join(WORK, 'no-network.mjs');
  writeFileSync(spy, "globalThis.fetch = () => Promise.reject(new Error('network is off'));\n");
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
  builds.noDaily = build('no-daily', { ...FIXTURE, daily: undefined });
  builds.partial = build('partial', { updatedAt: FIXTURE.updatedAt, daily: DAILY });
  builds.invalid = build('invalid', {
    ...FIXTURE,
    daily: { '2026-11-30': 4, '2026-11-29': -2, '2026-11-28': 'many', 'not-a-date': 5, '2026-11-27': 0 },
  });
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

const attr = (attrs: string, name: string): string | null => {
  const match = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : null;
};

const tags = (html: string, attribute: string) =>
  [...html.matchAll(new RegExp(`<([a-z][a-z0-9-]*)\\b([^>]*\\b${attribute}(?=\\s|>|=)[^>]*)>`, 'gi'))].map((match) => ({
    tag: match[1]!,
    attrs: match[2]!,
    start: match.index ?? 0,
  }));

const tagWith = (html: string, attribute: string) => tags(html, attribute)[0] ?? null;

const innerOf = (html: string, element: { start: number }) => {
  const openEnd = html.indexOf('>', element.start);
  const close = html.indexOf('</', openEnd);
  return plain(html.slice(openEnd + 1, close));
};

const decode = (value: string) =>
  value
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x27;|&#39;|&apos;/gi, "'")
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');

const plain = (html: string) =>
  decode(html.replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const digits = (value: string) => Number(value.replace(/[^\d]/g, ''));

const formattedDate = (lang: 'fr' | 'en', date: string) =>
  new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
    .format(new Date(`${date}T00:00:00Z`))
    .replace(/[\u00a0\u202f]/g, ' ');

const cellOf = (html: string, date: string) => tags(html, 'data-github-day').find((cell) => attr(cell.attrs, 'data-github-day') === date);

const datesEndingAt = (end: string, count: number) => {
  const endMs = Date.parse(`${end}T00:00:00Z`);
  return Array.from({ length: count }, (_, index) => new Date(endMs - (count - 1 - index) * DAY).toISOString().slice(0, 10));
};

type Rule = { selectors: string[]; body: string };
const parseCss = (source: string): Rule[] => {
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: Rule[] = [];
  const visit = (block: string) => {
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
      if (head.startsWith('@media') || head.startsWith('@supports') || head.startsWith('@layer')) visit(body);
      else if (!head.startsWith('@')) rules.push({ selectors: head.split(',').map((selector) => selector.trim()), body });
      index = cursor;
    }
  };
  visit(clean);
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

describe('#30 the heatmap covers 53 weeks of 7 days', () => {
  for (const [url, lang] of [['/', 'FR'], ['/en/', 'EN']] as const) {
    it(`${lang}: renders 371 consecutive days ending on the latest daily date`, () => {
      const s = goodSection(url);
      const heatmap = tagWith(s, 'data-github-heatmap');
      expect(heatmap, `${url}: no contribution heatmap`).not.toBeNull();

      const weeks = tags(s, 'data-github-week');
      expect(weeks, `${url}: not 53 weeks`).toHaveLength(53);
      const cells = tags(s, 'data-github-day');
      expect(cells, `${url}: not 7 days per week`).toHaveLength(53 * 7);
      expect(cells.map((cell) => attr(cell.attrs, 'data-github-day'))).toEqual(datesEndingAt(END, 371));
      expect(attr(cells[0]!.attrs, 'data-github-day')).toBe(FIRST);
      expect(attr(cells.at(-1)!.attrs, 'data-github-day')).toBe(END);

      for (let week = 0; week < 53; week++) {
        const start = cells.findIndex((cell, index) => index === week * 7);
        expect(start).toBe(week * 7);
      }
    });

    it(`${lang}: gives each day an intensity proportional to its count`, () => {
      const s = goodSection(url);
      for (const [date, level] of LEVELS) {
        const cell = cellOf(s, date);
        expect(cell, `${url}: ${date} is missing`).toBeDefined();
        expect(attr(cell!.attrs, 'data-level'), `${url}: ${date} level`).toBe(String(level));
        expect(Number(attr(cell!.attrs, 'data-count')), `${url}: ${date} count`).toBe(DAILY[date as keyof typeof DAILY] ?? 0);
      }
      // a day with no entry is empty too
      expect(attr(cellOf(s, '2026-11-24')!.attrs, 'data-level')).toBe('0');
      expect(Number(attr(cellOf(s, '2026-11-24')!.attrs, 'data-count'))).toBe(0);
    });

    it(`${lang}: labels every day and gives a non-colour intensity signal`, () => {
      const s = goodSection(url);
      const cells = tags(s, 'data-github-day');
      expect(cells, `${url}: no day cells to label`).toHaveLength(53 * 7);
      for (const cell of cells) {
        const date = attr(cell.attrs, 'data-github-day')!;
        const count = Number(attr(cell.attrs, 'data-count'));
        expect(attr(cell.attrs, 'role'), `${date}: the cell has no role`).toBe('img');
        const label = decode(attr(cell.attrs, 'aria-label') ?? '').replace(/[\u00a0\u202f]/g, ' ');
        expect(label, `${date}: the day has no accessible label`).toBeTruthy();
        expect(
          label!.includes(date) || label!.includes(formattedDate(lang === 'FR' ? 'fr' : 'en', date)),
          `${date}: the label does not name the date`,
        ).toBe(true);
        if (count === 0) {
          expect(label, `${date}: an empty day does not say no contribution`).toMatch(/aucune|no contribution|0/i);
          expect(attr(cell.attrs, 'data-level'), `${date}: an empty day is not empty`).toBe('0');
        } else {
          expect(label, `${date}: the label does not give the count`).toMatch(new RegExp(`\\b${count}\\b`));
          expect(Number(attr(cell.attrs, 'data-level'))).toBeGreaterThanOrEqual(1);
          expect(Number(attr(cell.attrs, 'data-level'))).toBeLessThanOrEqual(4);
        }
      }
    });

    it(`${lang}: summarises the total, the active days and the period`, () => {
      const s = goodSection(url);
      const summary = tagWith(s, 'data-github-heatmap-summary');
      expect(summary, `${url}: no heatmap summary`).not.toBeNull();

      const total = tagWith(s, 'data-github-heatmap-total');
      expect(total, `${url}: no total`).not.toBeNull();
      expect(digits(innerOf(s, total!)), `${url}: wrong total`).toBe(TOTAL);

      const active = tagWith(s, 'data-github-heatmap-active-days');
      expect(active, `${url}: no active day count`).not.toBeNull();
      expect(digits(innerOf(s, active!)), `${url}: wrong active day count`).toBe(ACTIVE);

      const start = tagWith(s, 'data-github-heatmap-start');
      const end = tagWith(s, 'data-github-heatmap-end');
      expect(start, `${url}: no period start`).not.toBeNull();
      expect(end, `${url}: no period end`).not.toBeNull();
      expect(attr(start!.attrs, 'datetime')).toBe(FIRST);
      expect(attr(end!.attrs, 'datetime')).toBe(END);
    });
  }
});

describe('#30 private contributions stay anonymous', () => {
  it('fills a day without naming a repository, and never exposes a private one', () => {
    const s = goodSection('/');
    const cell = cellOf(s, '2026-11-29');
    expect(cell, 'the day with private contributions is not filled').toBeDefined();
    expect(attr(cell!.attrs, 'data-level')).toBe('3');
    expect(Number(attr(cell!.attrs, 'data-count'))).toBe(8);
    expect(attr(cell!.attrs, 'aria-label')).not.toMatch(/alpha-board|beta-robot|secret-private-repo/);
    expect(page(builds.good!, '/')).not.toContain('secret-private-repo');
  });
});

describe('#30 the heatmap does not overflow a phone', () => {
  it('caps the container and lets it scroll or shrink at 390 px and 320 px', () => {
    expect(builds.good!.ok, builds.good!.error.slice(-400)).toBe(true);
    const rules = parseCss(cssOf(builds.good!));
    const heatmap = rules.filter((rule) => rule.selectors.some((selector) => selector.includes('hc-github-heatmap')));
    expect(heatmap.length, 'the heatmap has no CSS').toBeGreaterThan(0);
    expect(
      heatmap.some((rule) => /(?:^|;)\s*max-width\s*:\s*100%/i.test(rule.body)),
      'the heatmap has no 100 % width cap',
    ).toBe(true);
    expect(
      heatmap.some((rule) => /overflow-x\s*:\s*(auto|scroll)/i.test(rule.body)) ||
        heatmap.some((rule) => /grid-template-columns[^;]*(?:1fr|minmax\()/i.test(rule.body)),
      'the heatmap cannot shrink or scroll inside a phone',
    ).toBe(true);
    for (const rule of heatmap) {
      const width = rule.body.match(/(?:^|;)\s*(?:min-)?width\s*:\s*(\d+(?:\.\d+)?)px/i);
      if (width) expect(Number(width[1]), `${rule.selectors.join(', ')} is wider than 320 px`).toBeLessThanOrEqual(320);
    }
  });
});

describe('#30 missing or invalid data keeps the build safe', () => {
  it('hides the heatmap when daily counts are absent, while the rest of the section stays', () => {
    expect(builds.good!.ok, builds.good!.error.slice(-400)).toBe(true);
    expect(tagWith(goodSection('/'), 'data-github-heatmap'), 'the heatmap does not exist yet').not.toBeNull();

    const built = builds.noDaily!;
    expect(built.ok, built.error.slice(-400)).toBe(true);
    const s = section(page(built, '/'));
    expect(s, 'the section disappeared').not.toBeNull();
    expect(tagWith(s!, 'data-github-heatmap'), 'the heatmap survived without daily data').toBeNull();
    expect(s!).toContain('data-github-repo=');
  });

  it('keeps the heatmap when only the daily counts are present', () => {
    expect(builds.good!.ok, builds.good!.error.slice(-400)).toBe(true);
    expect(tagWith(goodSection('/'), 'data-github-heatmap'), 'the heatmap does not exist yet').not.toBeNull();

    const built = builds.partial!;
    expect(built.ok, built.error.slice(-400)).toBe(true);
    const s = sectionOf(built, '/');
    expect(tagWith(s, 'data-github-heatmap'), 'the heatmap disappeared with partial data').not.toBeNull();
    expect(s).toContain(`data-github-day="${END}"`);
  });

  it('ignores invalid days and counts without NaN or negative intensity', () => {
    expect(builds.good!.ok, builds.good!.error.slice(-400)).toBe(true);
    expect(tagWith(goodSection('/'), 'data-github-heatmap'), 'the heatmap does not exist yet').not.toBeNull();

    const built = builds.invalid!;
    expect(built.ok, built.error.slice(-400)).toBe(true);
    const s = sectionOf(built, '/');
    expect(tagWith(s, 'data-github-heatmap'), 'the heatmap disappeared on invalid data').not.toBeNull();
    expect(s).not.toMatch(/NaN|undefined|data-github-day="not-a-date"/);
    const ignored = cellOf(s, '2026-11-29');
    expect(ignored, 'the invalid day has no cell').toBeDefined();
    expect(attr(ignored!.attrs, 'data-count'), 'the negative count was kept').toBe('0');
    expect(attr(cellOf(s, '2026-11-30')!.attrs, 'data-level')).toBe('4');
    for (const cell of tags(s, 'data-github-day')) {
      expect(Number(attr(cell.attrs, 'data-level'))).toBeGreaterThanOrEqual(0);
      expect(Number(attr(cell.attrs, 'data-level'))).toBeLessThanOrEqual(4);
    }
  });
});
