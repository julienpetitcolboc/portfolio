// Acceptance tests for issue #19: a share button on the board copies the drawing link with a visible
// confirmation, the copied link previews the common "un dessin pour vous" image, and on a phone the
// button is a reachable target in its HUD corner that leaves the drawing area alone.
//
// Contract imposed by the tests (everything else is free):
//   - Home FR/EN contain one [data-share-drawing] button in a corner HUD, type=button, with the exact
//     aria-label "Partager le dessin" / "Share the drawing"; it points (aria-describedby) to a visible
//     role=status live region [data-share-status] with data-copied "Lien copié" / "Link copied".
//   - src/scripts/board/share-button.ts exports initShareButton(pageUrl, world), wires that button:
//     on click it writes shareUrl(pageUrl(), world()) to navigator.clipboard.writeText, shows
//     data-copied in the status for about 2 s, then clears it. board/index.ts imports and calls it with
//     location.href and the live world.
//   - The copied URL keeps the page path and query, and its #d= code rebuilds the same board.
//   - The home page's common og:image/twitter:image is an absolute 1200 × 630 PNG; the image texts
//     for both homes use the i18n sharePreview ("Un dessin pour vous" / "A drawing for you"), so every
//     drawing link on that page previews the same image.
//   - The share button CSS gives it a 44 × 44 px target, no larger box, and does not position it over
//     the board: it stays in a fixed HUD corner.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorld, type World } from '../../../src/scripts/board/life';
import { initialWorldFromUrl, shareUrl } from '../../../src/scripts/board/share';

const ROOT = process.cwd();
const OUT = join(ROOT, 'node_modules', '.cache', 'acceptance-19-dist');

type Lang = 'fr' | 'en';
type Page = { url: string; lang: Lang; html: string };

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const decode = (value: string) =>
  value
    .replace(/&#x27;|&#39;|&apos;/gi, "'")
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');

const norm = (value: string) => decode(value).replace(/\s+/g, ' ').trim();

const attr = (attrs: string, name: string): string | null => {
  const match = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return match ? decode(match[1] ?? match[2] ?? match[3] ?? '') : null;
};

const hasAttr = (attrs: string, name: string) => new RegExp(`(?:^|\\s)${name}(?:\\s|=|$)`, 'i').test(attrs);

const meta = (html: string, key: 'property' | 'name', value: string) =>
  html.match(new RegExp(`<meta\\s+${key}=["']${value}["']\\s+content=["']([^"']*)["']`, 'i'))?.[1] ?? null;

const buttons = (html: string) =>
  [...html.matchAll(/<button\b([^>]*\bdata-share-drawing\b[^>]*)>([\s\S]*?)<\/button>/gi)].map((match) => ({
    attrs: match[1]!,
    inner: match[2]!,
    start: match.index ?? 0,
  }));

const statusFor = (page: Page, buttonAttrs: string) => {
  const describedBy = attr(buttonAttrs, 'aria-describedby');
  expect(describedBy, `${page.url}: the share button has no aria-describedby`).toBeTruthy();
  const tags = [...page.html.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)].map((match) => ({
    tag: match[1]!.toLowerCase(),
    attrs: match[2]!,
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
  }));
  const status = tags.find((tag) => attr(tag.attrs, 'id') === describedBy!.split(/\s+/)[0]);
  expect(status, `${page.url}: aria-describedby points nowhere`).toBeDefined();
  expect(hasAttr(status!.attrs, 'data-share-status'), `${page.url}: the status is not marked data-share-status`).toBe(true);
  expect(attr(status!.attrs, 'role'), `${page.url}: the confirmation is not a status`).toBe('status');
  expect(attr(status!.attrs, 'aria-live'), `${page.url}: the confirmation is not live`).toBe('polite');
  const close = page.html.indexOf(`</${status!.tag}>`, status!.end);
  const inner = close < 0 ? '' : page.html.slice(status!.end, close);
  expect(norm(inner.replace(/<[^>]+>/g, '')), `${page.url}: the status is not empty before a click`).toBe('');
  expect(hasAttr(status!.attrs, 'hidden'), `${page.url}: the status can never show`).toBe(false);
  expect(attr(status!.attrs, 'aria-hidden'), `${page.url}: the status is hidden from screen readers`).toBeNull();
  expect(attr(status!.attrs, 'class') ?? '', `${page.url}: the status is visually hidden`).not.toMatch(/sr-only|visually-hidden/);
  return { attrs: status!.attrs, inner };
};

const hudOf = (page: Page, buttonStart: number) => {
  const before = page.html.slice(0, buttonStart);
  const huds = [...before.matchAll(/<div\b([^>]*\bclass="[^"]*\bhud\b[^"]*"[^>]*)>/gi)];
  expect(huds.length, `${page.url}: the share button is not inside a HUD`).toBeGreaterThan(0);
  return attr(huds.at(-1)![1]!, 'class') ?? '';
};

let pages: Page[] = [];
let css = '';

const SHARE_MODULE = '../../../src/scripts/board/share-button';
const shareModule: Partial<{ initShareButton: (pageUrl: () => string, world: () => World) => void }> = await import(
  /* @vite-ignore */ SHARE_MODULE
).catch(() => ({}));

beforeAll(() => {
  rmSync(OUT, { recursive: true, force: true });
  execFileSync('npx', ['astro', 'build', '--outDir', OUT], { cwd: ROOT, stdio: 'pipe' });
  pages = walk(OUT)
    .filter((file) => file.endsWith('.html'))
    .map((file) => {
      const url = '/' + relative(OUT, file).replace(/index\.html$/, '').replace(/\.html$/, '');
      return { url, lang: url.startsWith('/en/') || url === '/en' ? 'en' : 'fr', html: readFileSync(file, 'utf8') } as Page;
    });
  css =
    walk(OUT)
      .filter((file) => file.endsWith('.css'))
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n') +
    pages.flatMap((page) => [...page.html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]!)).join('\n');
}, 180_000);

afterAll(() => rmSync(OUT, { recursive: true, force: true }));

const homes = () => pages.filter((page) => page.url === '/' || page.url === '/en/');

const LABELS = { fr: 'Partager le dessin', en: 'Share the drawing' } as const;
const COPIED = { fr: 'Lien copié', en: 'Link copied' } as const;

describe('#19 the board has a labelled share button with a live confirmation', () => {
  it('shows one button in a HUD corner on each home, with the exact accessible label', () => {
    expect(homes()).toHaveLength(2);
    for (const page of homes()) {
      const found = buttons(page.html);
      expect(found, `${page.url}: no share button`).toHaveLength(1);
      const button = found[0]!;
      expect(attr(button.attrs, 'type')?.toLowerCase(), `${page.url}: not a real button`).toBe('button');
      expect(attr(button.attrs, 'aria-label'), `${page.url}: wrong accessible label`).toBe(LABELS[page.lang]);
      expect(hasAttr(button.attrs, 'hidden'), `${page.url}: the button is hidden`).toBe(false);
      expect(hasAttr(button.attrs, 'disabled'), `${page.url}: the button is disabled`).toBe(false);
      expect(hudOf(page, button.start), `${page.url}: the button is not in a HUD corner`).toMatch(/\b(tl|tr|bl|br)\b/);
    }
    for (const page of pages.filter((item) => item.url === '/cv/' || item.url === '/en/cv/')) {
      expect(buttons(page.html), `${page.url}: a share button on the CV`).toHaveLength(0);
    }
  });

  it('describes the button with a visible, empty, localized live status', () => {
    for (const page of homes()) {
      const button = buttons(page.html)[0]!;
      const status = statusFor(page, button.attrs);
      expect(attr(status.attrs, 'data-copied'), `${page.url}: no localized confirmation`).toBe(COPIED[page.lang]);
    }
  });

});

describe('#19 the share button copies the drawing link and confirms', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  type Listener = (event: any) => void;

  class FakeElement {
    readonly tagName: string;
    readonly attributes = new Map<string, string>();
    readonly dataset: Record<string, string> = {};
    readonly listeners = new Map<string, Listener[]>();
    textContent = '';

    constructor(tag: string, attrs: Record<string, string> = {}) {
      this.tagName = tag.toUpperCase();
      for (const [name, value] of Object.entries(attrs)) this.setAttribute(name, value);
    }

    setAttribute(name: string, value: string) {
      this.attributes.set(name.toLowerCase(), value);
      if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())] = value;
    }

    getAttribute(name: string) {
      return this.attributes.get(name.toLowerCase()) ?? null;
    }

    addEventListener(type: string, listener: Listener, _options?: unknown) {
      const list = this.listeners.get(type) ?? [];
      list.push(listener);
      this.listeners.set(type, list);
    }

    dispatchEvent(event: Record<string, any>) {
      event.target ??= this;
      event.currentTarget = this;
      (this.listeners.get(String(event.type)) ?? []).forEach((listener) => listener(event));
      return true;
    }

    matches(selector: string) {
      return selector.startsWith('[') && selector.endsWith(']') && this.attributes.has(selector.slice(1, -1).toLowerCase());
    }
  }

  class FakeDocument {
    constructor(private readonly elements: FakeElement[]) {}
    querySelector(selector: string) {
      return this.elements.find((element) => element.matches(selector)) ?? null;
    }
    querySelectorAll(selector: string) {
      return this.elements.filter((element) => element.matches(selector));
    }
  }

  const mount = () => {
    const world = createWorld(6, 4);
    world.cells[0] = 1;
    world.cells[7] = 1;
    world.cells[11] = 1;
    const button = new FakeElement('button', {
      'data-share-drawing': '',
      'aria-label': LABELS.fr,
      'aria-describedby': 'share-status',
    });
    const status = new FakeElement('span', {
      id: 'share-status',
      'data-share-status': '',
      'data-copied': COPIED.fr,
    });
    const document = new FakeDocument([button, status]);
    const clipboard = { writeText: vi.fn(async () => undefined) };
    const win = {
      setTimeout: (...args: Parameters<typeof setTimeout>) => globalThis.setTimeout(...args),
      clearTimeout: (...args: Parameters<typeof clearTimeout>) => globalThis.clearTimeout(...args),
    };
    vi.stubGlobal('document', document);
    vi.stubGlobal('navigator', { clipboard });
    vi.stubGlobal('window', win);
    return { world, button, status, clipboard };
  };

  const click = (button: FakeElement) =>
    button.dispatchEvent({ type: 'click', defaultPrevented: false, preventDefault() {} });

  const settle = async () => {
    for (let turn = 0; turn < 12; turn++) await Promise.resolve();
  };

  it('copies the page URL plus the current drawing code', async () => {
    const fixture = mount();
    expect(typeof shareModule.initShareButton, 'src/scripts/board/share-button.ts does not export initShareButton').toBe('function');
    shareModule.initShareButton!(() => 'https://sliiz.com/en/?utm=x', () => fixture.world);
    click(fixture.button);
    await settle();

    expect(fixture.clipboard.writeText).toHaveBeenCalledTimes(1);
    const calls = fixture.clipboard.writeText.mock.calls as unknown as string[][];
    const copied = calls[0]?.[0] ?? '';
    expect(copied, 'the share button copied nothing').not.toBe('');
    const parsed = new URL(copied);
    expect(parsed.origin + parsed.pathname).toBe('https://sliiz.com/en/');
    expect(parsed.searchParams.get('utm')).toBe('x');
    expect(parsed.hash.startsWith('#d=')).toBe(true);
    const reopened = initialWorldFromUrl(copied);
    expect(reopened).not.toBeNull();
    expect([reopened!.w, reopened!.h]).toEqual([fixture.world.w, fixture.world.h]);
    expect([...reopened!.cells]).toEqual([...fixture.world.cells]);
  });

  it('shows the confirmation for about two seconds, then clears it', async () => {
    const fixture = mount();
    shareModule.initShareButton!(() => 'https://sliiz.com/', () => fixture.world);
    click(fixture.button);
    await settle();
    expect(fixture.status.textContent).toBe(COPIED.fr);

    vi.advanceTimersByTime(1400);
    expect(fixture.status.textContent, 'the confirmation disappears too early').toBe(COPIED.fr);
    vi.advanceTimersByTime(1200);
    expect(fixture.status.textContent, 'the confirmation does not go away').toBe('');
  });
});

describe('#19 the home preview is the common "un dessin pour vous" image', () => {
  it('generates the 1200 × 630 image and uses the localized "un dessin pour vous" text', () => {
    const ogSource = readFileSync(join(ROOT, 'src/lib/og.ts'), 'utf8');
    const fr = readFileSync(join(ROOT, 'src/i18n/fr.ts'), 'utf8');
    const en = readFileSync(join(ROOT, 'src/i18n/en.ts'), 'utf8');
    expect(ogSource, 'the home preview does not use sharePreview').toMatch(/sharePreview/);
    expect(fr, 'no French sharePreview').toMatch(/Un dessin pour vous/i);
    expect(en, 'no English sharePreview').toMatch(/A drawing for you/i);

    for (const page of homes()) {
      const og = meta(page.html, 'property', 'og:image');
      const twitter = meta(page.html, 'name', 'twitter:image');
      expect(og, `${page.url}: no og:image`).not.toBeNull();
      expect(twitter, `${page.url}: no twitter:image`).toBe(og);
      expect(og, `${page.url}: not an absolute PNG`).toMatch(/^https:\/\/sliiz\.com\/[^?#\s]+\.png$/);
      const path = new URL(og!).pathname;
      const file = join(OUT, path);
      expect(existsSync(file), `${page.url}: ${path} is not generated`).toBe(true);
      const png = readFileSync(file);
      expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);

      const world = createWorld(5, 3);
      world.cells[2] = 1;
      const link = shareUrl(`https://sliiz.com${page.url}`, world);
      const parsed = new URL(link);
      expect(parsed.pathname).toBe(page.url);
      expect(parsed.search).toBe('');
      expect(parsed.hash.startsWith('#d=')).toBe(true);
      expect(og).not.toContain(parsed.hash.slice(1));
      expect(og).not.toContain('d=');
    }
  });
});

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
      if (head.startsWith('@media') || head.startsWith('@supports') || head.startsWith('@layer')) visit(body, [...media, head]);
      else if (!head.startsWith('@')) rules.push({ selectors: head.split(',').map((selector) => selector.trim()), body, media });
      index = cursor;
    }
  };
  visit(clean, []);
  return rules;
};

const length = (value: string | undefined) => {
  if (!value) return 0;
  const match = value.match(/([\d.]+)\s*(px|rem|em)/i);
  if (!match) return 0;
  return Number(match[1]) * (match[2]!.toLowerCase() === 'px' ? 1 : 16);
};

describe('#19 on a phone the share button is reachable and stays out of the drawing', () => {
  it('is a 44 px target in a HUD corner, not an overlay over the board', () => {
    const rules = parseCss(css);
    const shareRules = rules.filter((rule) => rule.selectors.some((selector) => /\.share-drawing|\[data-share-drawing\]/.test(selector)));
    expect(shareRules.length, 'the share button has no CSS').toBeGreaterThan(0);

    const target = shareRules.some((rule) => {
      const width = length(rule.body.match(/(?:min-)?width\s*:\s*[^;]+/i)?.[0]?.replace(/^[^:]+:\s*/, ''));
      const height = length(rule.body.match(/(?:min-)?height\s*:\s*[^;]+/i)?.[0]?.replace(/^[^:]+:\s*/, ''));
      return width >= 44 && height >= 44;
    });
    expect(target, 'the share button is not a 44 × 44 px target').toBe(true);

    for (const rule of shareRules) {
      const body = rule.body.toLowerCase();
      expect(body, `a share rule centers over the board: ${rule.selectors.join(', ')}`).not.toMatch(/inset\s*:\s*0|inset\s*:\s*0\s+0/);
      for (const match of body.matchAll(/(?:^|;)\s*(?:min-)?width\s*:\s*([\d.]+)px/gi)) {
        expect(Number(match[1]), `${rule.selectors.join(', ')} is wider than 48 px`).toBeLessThanOrEqual(48);
      }
      for (const match of body.matchAll(/(?:^|;)\s*(?:min-)?height\s*:\s*([\d.]+)px/gi)) {
        expect(Number(match[1]), `${rule.selectors.join(', ')} is taller than 48 px`).toBeLessThanOrEqual(48);
      }
    }

    for (const page of homes()) {
      const button = buttons(page.html)[0]!;
      expect(hudOf(page, button.start), `${page.url}: the share button left its HUD corner`).toMatch(/\b(tl|tr|bl|br)\b/);
    }
    expect(css, 'the share button is pinned over the whole screen').not.toMatch(/\.share-drawing\s*\{[^}]*\bposition\s*:\s*(?:fixed|absolute)[^}]*\binset\s*:\s*0/);
  });
});

describe('#19 the share button is wired to the live board', () => {
  it('imports initShareButton and gives it the page URL and the current world', () => {
    const source = readFileSync(join(ROOT, 'src/scripts/board/index.ts'), 'utf8');
    expect(source, 'the board does not import the share button').toMatch(/from\s+['"]\.\/share-button['"]/);
    expect(source, 'the board does not initialise the share button').toMatch(/initShareButton\s*\(/);
    expect(source, 'the share button does not receive the page URL').toMatch(/initShareButton\s*\([\s\S]{0,160}location\.href/);
  });
});
