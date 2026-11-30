// Acceptance tests for issue #16: the home page shows recent GitHub repositories and 12-month figures,
// built from src/data/github-stats.json, in French and English.
//
// The tests build the static site from a throw-away copy of the project, with a fixture in place of the
// real stats file, so they depend on neither the network nor the current numbers. They read the built HTML/CSS.
//
// Markup contract (everything else is free):
//   <section id="hc-github">                     the section, on / (FR) and /en/ (EN); absent when there is no usable data
//     [data-github-repo="<name>"]                one per repository, in the order shown, containing:
//         <a href="<repo url>">…<name>…</a>, the description, the language, <time datetime="<updatedAt>">visible date</time>
//     [data-github-stat="commits|activeDays|projects"]   the 12-month figure, as text
//     [data-github-language="<name>"]            one per language, biggest share first, text includes its share, e.g. "60 %"
//   Every class of the section starts with "hc-github", so its CSS can be told apart.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const WORK = join(ROOT, '.tmp-acceptance-16');

const FIXTURE = {
  updatedAt: '2026-11-30T11:07:49.521801Z',
  repos: [
    { name: 'alpha-board', description: 'Un plateau <b>vivant</b> & "rapide"', language: 'TypeScript', updatedAt: '2026-11-28T12:00:00Z', url: 'https://github.com/julienpetitcolboc/alpha-board' },
    { name: 'beta-robot', description: 'Robot suiveur de ligne', language: 'Python', updatedAt: '2026-09-14T12:00:00Z', url: 'https://github.com/julienpetitcolboc/beta-robot' },
    { name: 'gamma-site', description: '', language: null, updatedAt: '2026-05-02T12:00:00Z', url: 'https://github.com/julienpetitcolboc/gamma-site' },
    { name: 'delta-vr-experiment-with-a-very-long-repository-name', description: 'VR', language: 'CSS', updatedAt: '2025-12-24T12:00:00Z', url: 'https://github.com/julienpetitcolboc/delta-vr-experiment-with-a-very-long-repository-name' },
  ],
  totals: { commits: 1234, activeDays: 87, projects: 9 },
  languages: { TypeScript: 600, Python: 300, CSS: 100 },
};

type Built = { ok: boolean; error: string; files: Map<string, string>; fetchCalls: string };
const builds: Record<string, Built> = {};

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

/** Builds a copy of the project whose stats file is `stats` (undefined = file removed). */
const build = (name: string, stats: string | undefined): Built => {
  const dir = join(WORK, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const entry of ['src', 'public', 'astro.config.mjs', 'tsconfig.json', 'package.json']) cpSync(join(ROOT, entry), join(dir, entry), { recursive: true });
  const file = join(dir, 'src/data/github-stats.json');
  rmSync(file, { force: true });
  if (stats !== undefined) writeFileSync(file, stats);
  // any network call during the build is recorded (and refused)
  const spy = join(WORK, 'no-network.mjs');
  const log = join(dir, 'fetch.log');
  writeFileSync(spy, `import { appendFileSync } from 'node:fs';\nglobalThis.fetch = (u) => { appendFileSync(${JSON.stringify(log)}, String(u?.url ?? u) + '\\n'); return Promise.reject(new Error('network is off')); };\n`);
  let ok = true;
  let error = '';
  try {
    execFileSync('npx', ['astro', 'build'], {
      cwd: dir,
      stdio: 'pipe',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', NODE_OPTIONS: `--import=${spy}` },
    });
  } catch (e) {
    ok = false;
    error = String((e as { stderr?: Buffer }).stderr ?? e);
  }
  const files = new Map<string, string>();
  if (ok && existsSync(join(dir, 'dist'))) {
    for (const f of walk(join(dir, 'dist'))) if (/\.(html|css)$/.test(f)) files.set(f.slice(join(dir, 'dist').length), readFileSync(f, 'utf8'));
  }
  return { ok, error, files, fetchCalls: existsSync(log) ? readFileSync(log, 'utf8') : '' };
};

beforeAll(() => {
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });
  builds.good = build('good', JSON.stringify(FIXTURE));
  builds.absent = build('absent', undefined);
  builds.invalid = build('invalid', '{ not json');
  builds.empty = build('empty', '{}');
  builds.wrongTypes = build('wrong-types', JSON.stringify({ repos: 'nope', totals: [], languages: 3, updatedAt: 5 }));
  builds.noTotals = build('no-totals', JSON.stringify({ ...FIXTURE, totals: undefined, languages: undefined }));
}, 300_000);

afterAll(() => rmSync(WORK, { recursive: true, force: true }));

const page = (b: Built, url: '/' | '/en/') => b.files.get(url + 'index.html') ?? '';
const section = (html: string) => {
  const open = html.search(/<section\b[^>]*\bid=["']hc-github["']/);
  if (open < 0) return null;
  const end = html.indexOf('</section>', open);
  return html.slice(open, end + '</section>'.length);
};
const plain = (html: string) =>
  html.replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
/** "1 234", "1,234" and "1.234" all read as 1234. */
const digits = (s: string) => s.replace(/(?<=\d)[\s  ,.](?=\d{3}\b)/g, '');
const item = (html: string, attrName: string, value: string) => {
  const m = html.match(new RegExp(`<(\\w+)\\b[^>]*\\b${attrName}=["']${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>([\\s\\S]*?)</\\1>`));
  return m ? { html: m[0], text: plain(m[0]) } : null;
};
const goodSection = (url: '/' | '/en/') => {
  expect(builds.good.ok, builds.good.error.slice(-400)).toBe(true);
  const s = section(page(builds.good, url));
  expect(s, `${url} has no #hc-github section`).not.toBeNull();
  return s!;
};

describe('#16 the home page lists the recent public repositories, in French and English', () => {
  for (const [url, lang] of [['/', 'FR'], ['/en/', 'EN']] as const) {
    it(`${lang}: shows every repository with its name, description, language and update date`, () => {
      const s = goodSection(url);
      for (const repo of FIXTURE.repos) {
        const r = item(s, 'data-github-repo', repo.name);
        expect(r, `${repo.name} missing`).not.toBeNull();
        expect(r!.text).toContain(repo.name);
        if (repo.description && !repo.description.includes('<')) expect(r!.text).toContain(repo.description);
        if (repo.language) expect(r!.text).toContain(repo.language);
        const time = r!.html.match(/<time\b[^>]*datetime=["']([^"']+)["'][^>]*>([^<]+)<\/time>/);
        expect(time, `${repo.name} has no <time datetime>`).not.toBeNull();
        expect(time![1].startsWith(repo.updatedAt.slice(0, 10))).toBe(true);
        expect(time![2]).toContain(repo.updatedAt.slice(0, 4));
        expect(time![2]).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
      }
    });

    it(`${lang}: links every repository to its GitHub page`, () => {
      const s = goodSection(url);
      for (const repo of FIXTURE.repos) {
        const r = item(s, 'data-github-repo', repo.name)!;
        expect(r, `${repo.name} missing`).toBeTruthy();
        const a = r.html.match(/<a\b[^>]*>/g)?.find((tag) => tag.includes(`href="${repo.url}"`));
        expect(a, `${repo.name} has no link to ${repo.url}`).toBeTruthy();
        if (/target=["']_blank["']/.test(a!)) expect(a).toMatch(/rel=["'][^"']*noopener/);
      }
    });

    it(`${lang}: puts the most recently updated repository first`, () => {
      const s = goodSection(url);
      const at = FIXTURE.repos.map((r) => s.indexOf(`data-github-repo="${r.name}"`));
      expect(at.every((i) => i >= 0)).toBe(true);
      expect([...at].sort((a, b) => a - b)).toEqual(at);
    });

    it(`${lang}: prints a description as text, never as markup, and hides a missing language or description`, () => {
      const s = goodSection(url);
      expect(s).not.toContain('<b>vivant</b>');
      expect(s).toContain('&lt;b&gt;vivant&lt;/b&gt;');
      const gamma = item(s, 'data-github-repo', 'gamma-site');
      expect(gamma, 'gamma-site missing').not.toBeNull();
      expect(gamma!.text).not.toMatch(/\b(null|undefined|NaN)\b/);
    });
  }

  it('writes the update date the way each language does', () => {
    const date = (url: '/' | '/en/') => goodSection(url).match(/data-github-repo="alpha-board"[\s\S]*?<time\b[^>]*>([^<]+)<\/time>/)![1].trim();
    expect(date('/')).not.toBe(date('/en/'));
  });
});

describe('#16 the home page shows the 12-month figures', () => {
  for (const [url, lang, months] of [['/', 'FR', /12 mois/i], ['/en/', 'EN', /12 months/i]] as const) {
    it(`${lang}: says the figures cover 12 months, and shows commits, active days and projects`, () => {
      const s = goodSection(url);
      expect(plain(s)).toMatch(months);
      for (const [key, value] of Object.entries(FIXTURE.totals)) {
        const stat = item(s, 'data-github-stat', key);
        expect(stat, `no ${key} figure`).not.toBeNull();
        expect(digits(stat!.text)).toContain(String(value));
      }
    });

    it(`${lang}: says that private repositories count in the totals only`, () => {
      const text = plain(goodSection(url));
      expect(text).toMatch(url === '/' ? /priv[ée]/i : /private/i);
    });

    it(`${lang}: shows the language split, biggest share first, as text with a percentage`, () => {
      const s = goodSection(url);
      const expected: [string, number][] = [['TypeScript', 60], ['Python', 30], ['CSS', 10]];
      let last = -1;
      for (const [name, share] of expected) {
        const l = item(s, 'data-github-language', name);
        expect(l, `${name} missing from the split`).not.toBeNull();
        expect(l!.text).toMatch(new RegExp(`\\b${share}(?:[.,]0)?\\s?%`));
        const at = s.indexOf(`data-github-language="${name}"`);
        expect(at).toBeGreaterThan(last);
        last = at;
      }
    });
  }

  it('uses labels in the right language', () => {
    const fr = plain(goodSection('/'));
    const en = plain(goodSection('/en/'));
    expect(fr).toMatch(/jours?/i);
    expect(en).toMatch(/days?/i);
    expect(fr).not.toMatch(/\bactive days\b|\bprivate\b|\bmonths\b/i);
    expect(en).not.toMatch(/\bjours\b|\bpriv[ée]s?\b|\bmois\b/i);
  });

  it('builds the section from the file alone: no network call during the build', () => {
    goodSection('/');
    expect(builds.good.fetchCalls).toBe('');
  });
});

describe('#16 unavailable data never breaks the build', () => {
  const cases: [string, keyof typeof builds][] = [
    ['the stats file is missing', 'absent'],
    ['the stats file is not valid JSON', 'invalid'],
    ['the stats file is an empty object', 'empty'],
    ['the stats file has the wrong types', 'wrongTypes'],
  ];
  for (const [label, key] of cases) {
    it(`builds both home pages when ${label}, and hides the section or keeps it clean`, () => {
      const b = builds[key];
      expect(builds.good.ok && section(page(builds.good, '/')) !== null, 'the section does not exist yet').toBe(true);
      expect(b.ok, b.error.slice(-400)).toBe(true);
      for (const url of ['/', '/en/'] as const) {
        const html = page(b, url);
        expect(html.length, `${url} not built`).toBeGreaterThan(1000);
        expect(html).toContain('id="hc-projects"');
        const s = section(html);
        if (s) {
          expect(plain(s)).not.toMatch(/\b(NaN|undefined|null)\b|\[object/);
          expect(/data-github-repo=|data-github-stat=/.test(s), 'an empty section was left on the page').toBe(true);
        }
      }
    });
  }

  it('keeps the repositories when only the totals and languages are missing, with no NaN or empty figure', () => {
    const b = builds.noTotals;
    expect(b.ok, b.error.slice(-400)).toBe(true);
    for (const url of ['/', '/en/'] as const) {
      const s = section(page(b, url));
      expect(s, `${url}: repositories hidden although they are valid`).not.toBeNull();
      expect(s).toContain('data-github-repo="alpha-board"');
      expect(plain(s!)).not.toMatch(/\b(NaN|undefined|null)\b|\[object/);
    }
  });
});

describe('#16 on a phone and with reduced motion the section stays readable and still', () => {
  type Rule = { selector: string; body: string; media: string[] };
  const parse = (css: string): Rule[] => {
    const rules: Rule[] = [];
    const walkCss = (src: string, media: string[]) => {
      let i = 0;
      while (i < src.length) {
        const open = src.indexOf('{', i);
        if (open < 0) break;
        const head = src.slice(i, open).trim();
        let depth = 1;
        let j = open + 1;
        while (j < src.length && depth > 0) {
          if (src[j] === '{') depth++;
          else if (src[j] === '}') depth--;
          j++;
        }
        const body = src.slice(open + 1, j - 1);
        if (head.startsWith('@media') || head.startsWith('@supports') || head.startsWith('@layer')) walkCss(body, [...media, head]);
        else if (!head.startsWith('@')) rules.push({ selector: head, body, media });
        i = j;
      }
    };
    walkCss(css, []);
    return rules;
  };
  const sectionRules = () => {
    const css = [...builds.good.files].filter(([f]) => f.endsWith('.css')).map(([, c]) => c).join('\n') +
      [...builds.good.files.values()].flatMap((h) => [...h.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1])).join('\n');
    return parse(css).filter((r) => r.selector.includes('hc-github'));
  };

  it('is styled by its own hc-github… classes', () => {
    goodSection('/');
    expect(sectionRules().length).toBeGreaterThan(0);
  });

  it('declares no animation or transition except for visitors who accept motion', () => {
    goodSection('/');
    const rules = sectionRules();
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) {
      if (r.media.some((m) => /prefers-reduced-motion:\s*no-preference/.test(m))) continue;
      if (r.media.some((m) => /prefers-reduced-motion:\s*reduce/.test(m))) continue;
      expect(r.body, r.selector).not.toMatch(/(^|;|\s)animation(-name)?\s*:\s*(?!none)/);
      expect(r.body, r.selector).not.toMatch(/(^|;|\s)transition(-property)?\s*:\s*(?!none|0s|0ms)/);
    }
  });

  it('carries no script, canvas, video or SVG animation', () => {
    for (const url of ['/', '/en/'] as const) {
      // the section heading is the shared pixel title (it has its own canvas): only the body is checked
      const body = goodSection(url).replace(/<header\b[\s\S]*?<\/header>/i, '');
      expect(body).not.toMatch(/<(script|canvas|video|marquee|animate|animateTransform)\b/i);
    }
  });

  it('lets a long repository name wrap instead of overflowing a narrow screen', () => {
    goodSection('/');
    const wraps = sectionRules().some((r) => /overflow-wrap\s*:\s*(anywhere|break-word)|word-break\s*:\s*(break-all|break-word)/.test(r.body));
    expect(wraps).toBe(true);
  });

  it('sets no fixed width wider than a phone and no tiny text outside wide-screen rules', () => {
    goodSection('/');
    for (const r of sectionRules()) {
      const wide = r.media.some((m) => /min-width:\s*(5[6-9]\d|[6-9]\d\d|\d{4,})px/.test(m));
      if (wide) continue;
      for (const m of r.body.matchAll(/(?:^|;|\s)(?:min-)?width\s*:\s*(\d+(?:\.\d+)?)px/g)) {
        expect(Number(m[1]), `${r.selector}: ${m[0].trim()}`).toBeLessThanOrEqual(320);
      }
      for (const m of r.body.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)(px|rem|em)/g)) {
        const px = Number(m[1]) * (m[2] === 'px' ? 1 : 16);
        expect(px, `${r.selector}: ${m[0]}`).toBeGreaterThanOrEqual(11);
      }
    }
  });
});
