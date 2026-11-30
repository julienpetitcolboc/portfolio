// Acceptance test for the Umami tracker of issue #9: it must never hold the page.
// A slow or unreachable Umami would keep a deferred script ahead of Astro's modules,
// so the tracker loads with async, on every page except the exclusion page.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const OUT = join(ROOT, 'node_modules', '.cache', 'acceptance-9-async-dist');
const UMAMI_SCRIPT = 'https://umami.sliiz.com/script.js';
const UMAMI_SITE_ID = '4fb0e6cb-47ce-4a62-8332-c9db563c6ce8';

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

type Page = { file: string; html: string };

let pages: Page[] = [];

const scriptTags = (html: string) => [...html.matchAll(/<script\b([^>]*)>/gi)];
const attr = (attrs: string, name: string) =>
  attrs.match(new RegExp(`(?:^|\\s)${name}(?:=(?:"([^"]*)"|'([^']*)'|([^\\s>]+)))?(?=\\s|$)`, 'i'));
const attrValue = (attrs: string, name: string) => {
  const match = attrs.match(new RegExp(`(?:^|\\s)${name}(?:=(?:"([^"]*)"|'([^']*)'|([^\\s>]+)))?(?=\\s|$)`, 'i'));
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : null;
};
const umamiTracker = (html: string) => scriptTags(html).find((match) => attrValue(match[1], 'src') === UMAMI_SCRIPT);
const isExclusion = (html: string) => /localStorage\s*\.\s*setItem\(\s*['"]umami\.disabled['"]/.test(html);

beforeAll(() => {
  rmSync(OUT, { recursive: true, force: true });
  execFileSync('npx', ['astro', 'build', '--outDir', OUT], { cwd: ROOT, stdio: 'pipe' });
  pages = walk(OUT)
    .filter((file) => file.endsWith('.html'))
    .map((file) => ({ file: relative(OUT, file), html: readFileSync(file, 'utf8') }));
}, 180_000);

afterAll(() => rmSync(OUT, { recursive: true, force: true }));

describe('#9 the Umami tracker never blocks the page', () => {
  it('loads with async, never defer, on every page but the exclusion page', () => {
    expect(pages.length).toBeGreaterThan(0);
    for (const page of pages) {
      if (isExclusion(page.html)) continue;
      const tag = umamiTracker(page.html);
      expect(tag, `${page.file} has no Umami script`).toBeTruthy();
      const attrs = tag![1];
      expect(attr(attrs, 'async') !== null, `${page.file} tracker is not async`).toBe(true);
      expect(attr(attrs, 'defer'), `${page.file} tracker is deferred`).toBeNull();
      expect(attrValue(attrs, 'data-website-id'), page.file).toBe(UMAMI_SITE_ID);
    }
  });

  it('keeps automatic page views on, so an async load still reports the visit', () => {
    for (const page of pages) {
      if (isExclusion(page.html)) continue;
      const tag = umamiTracker(page.html)!;
      expect(attrValue(tag[1], 'data-auto-track'), page.file).not.toBe('false');
      expect(attrValue(tag[1], 'data-do-not-track'), page.file).toBeNull();
      expect(attrValue(tag[1], 'data-exclude-search'), page.file).toBeNull();
    }
  });
});
