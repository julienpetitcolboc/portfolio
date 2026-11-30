// Acceptance tests for the #15 follow-up: the GitHub section shows when its data was generated,
// prints "<1 %" for tiny language shares, caps the repository list at the 6 most recent and links to
// all repositories, and its links are at least 44 px tall on a phone.
//
// The tests build the static site from a throw-away copy of the project with a fixture in place of
// src/data/github-stats.json, without network. They read the built HTML and CSS.
//
// Markup contract (everything else is free):
//   inside #hc-github: the label "Données au" (FR) / "Data as of" (EN) followed by
//     <time datetime="<updatedAt>">localized date</time>, formatted like the repository dates
//   [data-github-language="<name>"] text shows "<1 %" when the exact share is below 1 %, and a normal
//     rounded percentage otherwise
//   at most 6 [data-github-repo] items, the most recently updated first; the others are absent
//   a link to https://github.com/julienpetitcolboc?tab=repositories labelled "Tous les dépôts" / "All repositories"
//   every link of the section: display not inline, and a height/min-height of at least 44 px on phones
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const WORK = join(ROOT, '.tmp-acceptance-15');
const UPDATED_AT = '2026-11-30T11:07:49.521801Z';
const ALL_REPOS = 'https://github.com/julienpetitcolboc?tab=repositories';

type Repo = { name: string; description: string; language: string | null; updatedAt: string; url: string };

/** Deliberately out of date order, to prove the section sorts by updatedAt instead of file order. */
const REPO_SPECS: [string, string][] = [
  ['eta-old', '2026-06-01T12:00:00Z'],
  ['alpha-recent', '2026-11-28T12:00:00Z'],
  ['iota-oldest', '2026-04-01T12:00:00Z'],
  ['gamma-mid', '2026-10-01T12:00:00Z'],
  ['theta-old', '2026-05-01T12:00:00Z'],
  ['beta-second', '2026-11-20T12:00:00Z'],
  ['zeta-sixth', '2026-07-05T12:00:00Z'],
  ['delta-fourth', '2026-09-15T12:00:00Z'],
  ['epsilon-fifth', '2026-08-10T12:00:00Z'],
];

const REPOS: Repo[] = REPO_SPECS.map(([name, updatedAt]) => ({
  name,
  description: '',
  language: 'TypeScript',
  updatedAt,
  url: `https://github.com/julienpetitcolboc/${name}`,
}));

const FIXTURE = {
  updatedAt: UPDATED_AT,
  repos: REPOS,
  totals: { commits: 254, activeDays: 21, projects: 6 },
  // Rust is 0.59 %: rounding alone would print 1 %, so it must be treated from the exact share.
  languages: { TypeScript: 9950, Python: 200, Rust: 60, Elixir: 5 },
};

const RECENT = ['alpha-recent', 'beta-second', 'gamma-mid', 'delta-fourth', 'epsilon-fifth', 'zeta-sixth'];
const OLD = ['eta-old', 'theta-old', 'iota-oldest'];

let built = false;
let buildError = '';
let files = new Map<string, string>();

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

beforeAll(() => {
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });
  const dir = join(WORK, 'project');
  for (const entry of ['src', 'public', 'astro.config.mjs', 'tsconfig.json', 'package.json']) {
    cpSync(join(ROOT, entry), join(dir, entry), { recursive: true });
  }
  writeFileSync(join(dir, 'src/data/github-stats.json'), JSON.stringify(FIXTURE));

  // any network call during the build is recorded and refused
  const spy = join(WORK, 'no-network.mjs');
  const log = join(dir, 'fetch.log');
  writeFileSync(
    spy,
    `import { appendFileSync } from 'node:fs';\nglobalThis.fetch = (u) => { appendFileSync(${JSON.stringify(log)}, String(u?.url ?? u) + '\\n'); return Promise.reject(new Error('network is off')); };\n`,
  );
  try {
    execFileSync('npx', ['astro', 'build'], {
      cwd: dir,
      stdio: 'pipe',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', NODE_OPTIONS: `--import=${spy}` },
    });
    built = true;
  } catch (error) {
    buildError = String((error as { stderr?: Buffer }).stderr ?? error);
  }
  if (built && existsSync(join(dir, 'dist'))) {
    for (const file of walk(join(dir, 'dist'))) {
      if (/\.(html|css)$/.test(file)) files.set(file.slice(join(dir, 'dist').length), readFileSync(file, 'utf8'));
    }
  }
}, 300_000);

afterAll(() => rmSync(WORK, { recursive: true, force: true }));

const page = (url: '/' | '/en/') => files.get(url + 'index.html') ?? '';

const section = (html: string) => {
  const open = html.search(/<section\b[^>]*\bid=["']hc-github["']/);
  if (open < 0) return null;
  const end = html.indexOf('</section>', open);
  return html.slice(open, end + '</section>'.length);
};

const sectionOf = (url: '/' | '/en/') => {
  expect(built, buildError.slice(-400)).toBe(true);
  const html = page(url);
  const found = section(html);
  expect(found, `${url} has no #hc-github section`).not.toBeNull();
  return found!;
};

const attrValue = (attrs: string, name: string): string | null => {
  const match = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : null;
};

const decode = (value: string) =>
  value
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

const item = (html: string, name: string, value: string) => {
  const match = html.match(
    new RegExp(`<(\\w+)\\b[^>]*\\b${name}=["']${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>([\\s\\S]*?)</\\1>`),
  );
  return match ? { html: match[0], text: plain(match[0]) } : null;
};

const dateText = (lang: 'FR' | 'EN') =>
  new Intl.DateTimeFormat(lang === 'FR' ? 'fr-FR' : 'en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
    .format(new Date(UPDATED_AT))
    .replace(/[\u00a0\u202f]/g, ' ');

describe('#15 the section shows when its data was generated', () => {
  for (const [url, lang] of [['/', 'FR'], ['/en/', 'EN']] as const) {
    it(`${lang}: shows the localized updatedAt date, not the raw timestamp`, () => {
      const s = sectionOf(url);
      expect(plain(s), `${url}: no "Données au" / "Data as of" label`).toMatch(lang === 'FR' ? /Données au/ : /Data as of/);
      const time = s.match(new RegExp(`<time\\b[^>]*datetime=["']${UPDATED_AT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>([^<]*)</time>`));
      expect(time, `${url}: no <time datetime="${UPDATED_AT}">`).not.toBeNull();
      expect(time![1].replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()).toBe(dateText(lang));
      expect(time![1]).not.toContain('2026-11-30T');
      expect(plain(s)).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
    });
  }

  it('writes the same instant the way each language does', () => {
    const fr = sectionOf('/').match(new RegExp(`datetime=["']${UPDATED_AT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>([^<]*)</time>`))![1];
    const en = sectionOf('/en/').match(new RegExp(`datetime=["']${UPDATED_AT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'][^>]*>([^<]*)</time>`))![1];
    expect(fr).not.toBe(en);
    expect(fr).toMatch(/2026/);
    expect(en).toMatch(/2026/);
  });
});

describe('#15 language shares below one percent', () => {
  for (const [url, lang] of [['/', 'FR'], ['/en/', 'EN']] as const) {
    it(`${lang}: shows "<1 %" for Rust (0.59 %) and Elixir (0.05 %), normal percentages elsewhere`, () => {
      const s = sectionOf(url);
      for (const name of ['Rust', 'Elixir']) {
        const language = item(s, 'data-github-language', name);
        expect(language, `${url}: ${name} missing from the split`).not.toBeNull();
        expect(language!.text, `${url}: ${name} does not show "<1 %"`).toMatch(/<\s*1\s*%/);
        expect(language!.text, `${url}: ${name} is shown as 0 %`).not.toMatch(/(^|[^<])\b0\s*%/);
      }
      expect(item(s, 'data-github-language', 'TypeScript')!.text).toMatch(/\b97\s*%/);
      expect(item(s, 'data-github-language', 'Python')!.text).toMatch(/\b2\s*%/);
      const order = ['TypeScript', 'Python', 'Rust', 'Elixir'].map((name) => s.indexOf(`data-github-language="${name}"`));
      expect(order.every((at) => at >= 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    });
  }
});

describe('#15 the repository list is capped and links to all repositories', () => {
  for (const [url, lang] of [['/', 'FR'], ['/en/', 'EN']] as const) {
    it(`${lang}: lists only the 6 most recently updated repositories`, () => {
      const s = sectionOf(url);
      const names = [...s.matchAll(/data-github-repo="([^"]+)"/g)].map((match) => match[1]!);
      expect(names).toHaveLength(6);
      expect(names).toEqual(RECENT);
      for (const name of OLD) expect(names, `${url}: ${name} should be hidden`).not.toContain(name);
    });

    it(`${lang}: links to all repositories with a localized label`, () => {
      const s = sectionOf(url);
      const link = [...s.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].find(
        (match) => (attrValue(match[1]!, 'href') ?? '').replace(/\/$/, '') === ALL_REPOS,
      );
      expect(link, `${url}: no link to ${ALL_REPOS}`).toBeDefined();
      expect(plain(link![2]!)).toMatch(lang === 'FR' ? /tous les dépôts/i : /all repositories/i);
    });
  }

  it('does not depend on the order of repos in the file', () => {
    const names = [...sectionOf('/').matchAll(/data-github-repo="([^"]+)"/g)].map((match) => match[1]!);
    expect(names).toEqual(RECENT);
    // the fixture's file order starts with an old repository: the section sorted it out
    expect(REPO_SPECS[0]![0]).toBe('eta-old');
    expect(names[0]).toBe('alpha-recent');
  });
});

describe('#15 on a phone every link of the section is at least 44 px tall', () => {
  type Rule = { selector: string; body: string; media: string[] };
  const parse = (css: string): Rule[] => {
    const rules: Rule[] = [];
    const walkCss = (src: string, media: string[]) => {
      let index = 0;
      while (index < src.length) {
        const open = src.indexOf('{', index);
        if (open < 0) break;
        const head = src.slice(index, open).trim();
        let depth = 1;
        let cursor = open + 1;
        while (cursor < src.length && depth > 0) {
          if (src[cursor] === '{') depth++;
          else if (src[cursor] === '}') depth--;
          cursor++;
        }
        const body = src.slice(open + 1, cursor - 1);
        if (head.startsWith('@media') || head.startsWith('@supports') || head.startsWith('@layer')) {
          walkCss(body, [...media, head]);
        } else if (!head.startsWith('@')) {
          rules.push({ selector: head, body, media });
        }
        index = cursor;
      }
    };
    walkCss(css, []);
    return rules;
  };

  const sectionRules = () => {
    const css =
      [...files].filter(([file]) => file.endsWith('.css')).map(([, content]) => content).join('\n') +
      [...files.values()]
        .flatMap((html) => [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]!))
        .join('\n');
    return parse(css).filter((rule) => rule.selector.includes('hc-github'));
  };

  const onPhone = (media: string[]) => media.every((query) => !/min-width\s*:\s*(5[6-9]\d|[6-9]\d\d|\d{4,})px/.test(query));

  const height = (body: string) => {
    const match = body.match(/(?:min-)?(?:block-)?height\s*:\s*([\d.]+)(px|rem|em)/i);
    if (!match) return 0;
    return Number(match[1]) * (match[2]!.toLowerCase() === 'px' ? 1 : 16);
  };

  const displayed = (body: string) =>
    /(?:^|;)\s*display\s*:\s*(?:inline-flex|flex|inline-block|block|grid|inline-grid)\b/i.test(body);

  const applies = (selector: string, attrs: string) => {
    const cleaned = selector.replace(/::?[a-z-]+(?:\([^)]*\))?/gi, '');
    const last = cleaned.split(/[\s>+~]+/).filter(Boolean).pop() ?? '';
    const classes = (attrValue(attrs, 'class') ?? '').split(/\s+/).filter(Boolean);
    return last === 'a' || classes.some((name) => cleaned.includes(`.${name}`));
  };

  it('applies a 44 px height to every link, with a display that honours it', () => {
    const s = sectionOf('/');
    const anchors = [...s.matchAll(/<a\b([^>]*)>/gi)].map((match) => match[1]!);
    expect(anchors.length, 'the section has no links').toBeGreaterThan(6);
    const rules = sectionRules();
    expect(rules.length, 'the section has no CSS').toBeGreaterThan(0);
    for (const attrs of anchors) {
      const href = attrValue(attrs, 'href') ?? '(no href)';
      const found = rules.some(
        (rule) => onPhone(rule.media) && applies(rule.selector, attrs) && height(rule.body) >= 44 && displayed(rule.body),
      );
      expect(found, `${href}: no rule gives this link a 44 px height on a phone`).toBe(true);
    }
  });
});
