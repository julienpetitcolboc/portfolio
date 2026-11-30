// Acceptance tests for issue #9: Umami audience measurement on every page.
// They build the static site once and read the generated files: no network, no browser, no clock.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const OUT = join(ROOT, 'node_modules', '.cache', 'acceptance-9-dist');
const UMAMI_SCRIPT = 'https://umami.sliiz.com/script.js';
const UMAMI_SITE_ID = '4fb0e6cb-47ce-4a62-8332-c9db563c6ce8';

type Page = { file: string; url: string; html: string; lang: 'fr' | 'en' };

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

let pages: Page[] = [];
let allFiles: string[] = [];

const scriptTags = (html: string) => [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
const attr = (attrs: string, name: string) => attrs.match(new RegExp(`(?:^|\\s)${name}(?:=(?:"([^"]*)"|'([^']*)'|([^\\s>]+)))?(?=\\s|$)`, 'i'));
const attrValue = (attrs: string, name: string) => {
  const m = attr(attrs, name);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null;
};
const anchors = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>/gi)].map((m) => ({ attrs: m[1], href: attrValue(m[1], 'href') ?? '' }));
const umamiTracker = (html: string) =>
  scriptTags(html).find((m) => attrValue(m[1], 'src') === UMAMI_SCRIPT);
const text = (html: string) =>
  html.replace(/<[^>]+>/g, ' ').replace(/&#39;|&apos;|&rsquo;|’/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').toLowerCase();

/** The exclusion page: the one that stores Umami's opt-out flag in the visitor's browser. */
const exclusionPages = () => pages.filter((p) => /localStorage\s*\.\s*setItem\(\s*['"]umami\.disabled['"]/.test(p.html));
const trackedPages = () => {
  const excluded = new Set(exclusionPages().map((p) => p.file));
  return pages.filter((p) => !excluded.has(p.file));
};

beforeAll(() => {
  rmSync(OUT, { recursive: true, force: true });
  execFileSync('npx', ['astro', 'build', '--outDir', OUT], { cwd: ROOT, stdio: 'pipe' });
  allFiles = walk(OUT);
  pages = allFiles
    .filter((f) => f.endsWith('.html'))
    .map((file) => {
      const url = '/' + relative(OUT, file).replace(/index\.html$/, '').replace(/\.html$/, '');
      return { file, url, html: readFileSync(file, 'utf8'), lang: url.startsWith('/en/') || url === '/en/' ? 'en' : 'fr' } as Page;
    });
}, 180_000);

afterAll(() => rmSync(OUT, { recursive: true, force: true }));

describe('#9 a visit to any page, FR or EN, is sent to Umami with country and referrer', () => {
  it('loads the Umami tracker for this site on every page', () => {
    for (const page of trackedPages()) {
      const tag = umamiTracker(page.html);
      expect(tag, `${page.url} has no Umami script`).toBeTruthy();
      expect(attrValue(tag![1], 'data-website-id'), page.url).toBe(UMAMI_SITE_ID);
    }
  });

  it('keeps automatic page views on and does not hide the referrer', () => {
    for (const page of trackedPages()) {
      const tag = umamiTracker(page.html);
      expect(tag, `${page.url} has no Umami script`).toBeTruthy();
      expect(attrValue(tag![1], 'data-auto-track'), page.url).not.toBe('false');
      expect(attrValue(tag![1], 'data-exclude-search'), page.url).toBeNull();
      expect(attrValue(tag![1], 'data-do-not-track'), page.url).toBeNull();
      expect(page.html, page.url).not.toMatch(/<meta[^>]+name=["']referrer["'][^>]+content=["']no-referrer["']/i);
    }
  });
});

describe('#9 downloads and outbound clicks are tracked as named events', () => {
  const everyAnchor = () => pages.flatMap((p) => anchors(p.html).map((a) => ({ ...a, url: p.url })));
  const isPdf = (h: string) => /\.pdf(?:[?#].*)?$/i.test(h);
  const isGithubProfile = (h: string) => /^https:\/\/(www\.)?github\.com\/[^/?#]+\/?$/i.test(h);
  const isLinkedin = (h: string) => /^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(h);
  const isMail = (h: string) => /^mailto:/i.test(h);

  const expectTagged = (match: (href: string) => boolean, event: string) => {
    const found = everyAnchor().filter((a) => match(a.href));
    expect(found.length, `no link for ${event} in the built site`).toBeGreaterThan(0);
    for (const a of found) {
      expect(attrValue(a.attrs, 'data-umami-event'), `${a.url} → ${a.href}`).toBe(event);
    }
  };

  it('reports cv-download when the CV is downloaded', () => expectTagged(isPdf, 'cv-download'));
  it('reports click-github when the GitHub profile link is clicked', () => expectTagged(isGithubProfile, 'click-github'));
  it('reports click-linkedin when the LinkedIn link is clicked', () => expectTagged(isLinkedin, 'click-linkedin'));
  it('reports click-email when the e-mail link is clicked', () => expectTagged(isMail, 'click-email'));

  it('offers the four events on both the French and the English home page', () => {
    for (const url of ['/', '/en/']) {
      const page = pages.find((p) => p.url === url)!;
      const events = anchors(page.html).map((a) => attrValue(a.attrs, 'data-umami-event'));
      for (const e of ['cv-download', 'click-github', 'click-linkedin', 'click-email']) {
        expect(events, `${url} lacks ${e}`).toContain(e);
      }
    }
  });
});

describe('#9 Julien can exclude his own visits with an exclusion URL', () => {
  it('has exactly one page that sets the Umami opt-out flag in the browser', () => {
    expect(exclusionPages().length).toBe(1);
  });

  it('keeps that page out of search engines, the sitemap, robots.txt and every link', () => {
    const [page] = exclusionPages();
    expect(page, 'no exclusion page').toBeTruthy();
    expect(page.html).toMatch(/<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i);

    const slug = page.url.replace(/\/$/, '');
    expect(slug.length).toBeGreaterThan(1);
    const sitemaps = allFiles.filter((f) => /sitemap[^/]*\.xml$/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n');
    expect(sitemaps).not.toContain(slug);
    expect(readFileSync(join(OUT, 'robots.txt'), 'utf8')).not.toContain(slug);
    for (const other of pages.filter((p) => p !== page)) {
      expect(anchors(other.html).some((a) => a.href.replace(/\/$/, '').endsWith(slug)), `${other.url} links to the exclusion page`).toBe(false);
    }
  });

  it('cannot be guessed: its address is not a plain word like /exclude or /optout', () => {
    const [page] = exclusionPages();
    expect(page, 'no exclusion page').toBeTruthy();
    expect(page.url).not.toMatch(/^\/(en\/)?(exclude|exclusion|optout|opt-out|ignore|me|admin|analytics|umami)\/?$/i);
    expect(page.url.replace(/\W/g, '').length).toBeGreaterThanOrEqual(12);
  });

  it('writes a truthy flag, so the Umami tracker (which honours umami.disabled) stays silent afterwards', () => {
    const [page] = exclusionPages();
    expect(page, 'no exclusion page').toBeTruthy();
    const set = page.html.match(/localStorage\s*\.\s*setItem\(\s*['"]umami\.disabled['"]\s*,\s*([^)]+)\)/);
    expect(set).toBeTruthy();
    expect(['0', "'0'", '"0"', 'false', "''", '""', 'null', 'undefined']).not.toContain(set![1].trim());
  });
});

describe('#9 no cookie is ever set', () => {
  const jsFiles = () => allFiles.filter((f) => f.endsWith('.js') || f.endsWith('.mjs'));

  it('measures with the cookieless Umami tracker and writes no cookie from the pages or their bundles', () => {
    expect(trackedPages().every((p) => umamiTracker(p.html))).toBe(true);
    expect(trackedPages().length).toBeGreaterThan(0);
    for (const page of pages) expect(page.html, page.url).not.toMatch(/document\s*\.\s*cookie/);
    for (const f of jsFiles()) expect(readFileSync(f, 'utf8'), f).not.toMatch(/document\s*\.\s*cookie\s*=/);
  });

  it('loads no other third-party script than the Umami tracker', () => {
    expect(trackedPages().every((p) => umamiTracker(p.html))).toBe(true);
    for (const page of pages) {
      for (const [, attrs] of scriptTags(page.html)) {
        const src = attrValue(attrs, 'src');
        if (src && /^(https?:)?\/\//.test(src)) expect(src, page.url).toBe(UMAMI_SCRIPT);
      }
    }
  });

  it('has no server rule that sets a cookie', () => {
    expect(trackedPages().every((p) => umamiTracker(p.html))).toBe(true);
    const caddyfile = existsSync(join(ROOT, 'Caddyfile')) ? readFileSync(join(ROOT, 'Caddyfile'), 'utf8') : '';
    expect(caddyfile).not.toMatch(/set-cookie/i);
  });
});

describe('#9 the footer says the measurement is anonymous and cookie-free', () => {
  const footerText = (url: string) => {
    const page = pages.find((p) => p.url === url)!;
    const m = page.html.match(/<footer\b[\s\S]*?<\/footer>/i);
    expect(m, `${url} has no footer`).toBeTruthy();
    return text(m![0]);
  };

  it('in French: « mesure d\'audience anonyme, sans cookie »', () => {
    expect(footerText('/')).toContain("mesure d'audience anonyme, sans cookie");
  });

  it('in English: anonymous audience measurement, no cookie', () => {
    const t = footerText('/en/');
    expect(t).not.toContain("mesure d'audience");
    expect(t).toMatch(/anonymous (audience |visitor |traffic )?(measurement|analytics|statistics|stats)[^.]*(no|without|cookie-?free|cookieless)[^.]*cookie|anonymous[^.]*cookie-?(free|less)/);
  });
});

describe('#9 the site works normally when Umami is unavailable', () => {
  it('loads the tracker without blocking the page (defer or async, never in a blocking inline load)', () => {
    for (const page of trackedPages()) {
      const tag = umamiTracker(page.html);
      expect(tag, `${page.url} has no Umami script`).toBeTruthy();
      const attrs = tag![1];
      expect(attr(attrs, 'defer') !== null || attr(attrs, 'async') !== null, `${page.url} tracker blocks rendering`).toBe(true);
      expect(attrValue(attrs, 'type'), page.url).not.toBe('module');
    }
  });

  it('never calls the umami global without checking that it exists', () => {
    expect(trackedPages().every((p) => umamiTracker(p.html))).toBe(true);
    const sources = [
      ...pages.flatMap((p) => scriptTags(p.html).map((m) => ({ name: p.url, code: m[2] }))),
      ...allFiles.filter((f) => f.endsWith('.js')).map((f) => ({ name: f, code: readFileSync(f, 'utf8') })),
    ];
    for (const { name, code } of sources) {
      for (const m of code.matchAll(/(?<![\w$.'"/-])umami\s*\.\s*(track|identify)\b/g)) {
        const before = code.slice(Math.max(0, m.index! - 80), m.index!);
        expect(before, `${name}: unguarded umami call`).toMatch(/(typeof\s+(window\.)?umami|window\.umami\s*\?|umami\s*\?|umami\s*&&|window\.umami\s*&&|if\s*\(\s*(window\.)?umami)[^;]*$/);
      }
    }
  });

  it('does not wait for Umami to render: no preload or preconnect that the page depends on, no document.write', () => {
    expect(trackedPages().every((p) => umamiTracker(p.html))).toBe(true);
    for (const page of pages) {
      expect(page.html, page.url).not.toMatch(/document\s*\.\s*write/);
      expect(page.html, page.url).not.toMatch(/<link[^>]+rel=["']stylesheet["'][^>]+umami\.sliiz\.com/i);
    }
  });
});
