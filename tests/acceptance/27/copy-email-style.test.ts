// Acceptance tests for issue #27: the e-mail copy button must be a discreet icon with a 44 × 44 px
// target, not the current bordered box. The tests build the static site once and read the produced
// HTML and CSS; no browser, no network, no clock.
//
// Contract imposed by the tests (everything else is free):
//   - the button contains exactly one inline <svg> icon, about 16 px (14–18), aria-hidden, and no
//     visible text; its aria-label stays "Copier l'adresse e-mail" / "Copy email address";
//   - at rest the button has no visible border, background or shadow, and still offers a 44 × 44 px
//     target (its own box or an absolutely positioned ::before/::after);
//   - :focus-visible draws an outline of at least 2 px, not removed;
//   - the confirmation stays a role="status" live region, is 11–12 px, and is out of the normal flow
//     (position absolute or fixed, pointer-events: none), capped so it cannot overflow at 320 px.
//
// The clipboard behaviour and its no-clipboard fallback are unchanged and already locked by
// tests/acceptance/11/: this suite does not duplicate them.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const OUT = join(ROOT, 'node_modules', '.cache', 'acceptance-27-dist');
const LABEL = { fr: "Copier l'adresse e-mail", en: 'Copy email address' } as const;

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

type CopyButton = { attrs: string; inner: string; start: number };

const copyButtons = (html: string): CopyButton[] =>
  [...html.matchAll(/<button\b([^>]*\bdata-copy-email\b[^>]*)>([\s\S]*?)<\/button>/gi)].map((match) => ({
    attrs: match[1]!,
    inner: match[2]!,
    start: match.index ?? 0,
  }));

const pagesWithButtons = () => pages.filter((page) => copyButtons(page.html).length > 0);

// ---- built pages and CSS -------------------------------------------------------------------------

let pages: Page[] = [];
let css = '';

type Rule = { selectors: string[]; body: string; media: string[]; order: number };

const parseCss = (source: string): Rule[] => {
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: Rule[] = [];
  let order = 0;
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
        rules.push({ selectors: head.split(',').map((selector) => selector.trim()), body, media, order: order++ });
      }
      index = cursor;
    }
  };
  visit(clean, []);
  return rules;
};

const declarations = (body: string): Map<string, string> => {
  const found = new Map<string, string>();
  for (const part of body.split(';')) {
    const colon = part.indexOf(':');
    if (colon < 0) continue;
    found.set(part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).trim());
  }
  return found;
};

/** Rules that apply at 320 px and 390 px: no min-width of 560 px or more. */
const onPhone = (rule: Rule) => rule.media.every((query) => !/min-width\s*:\s*(5[6-9]\d|[6-9]\d\d|\d{4,})px/.test(query));

const matchesButton = (selector: string) => /\.copy-email-button(?![\w-])/.test(selector);
const matchesStatus = (selector: string) => /\.copy-email-status(?![\w-])/.test(selector);
const matchesWrapper = (selector: string) => /\.copy-email(?![\w-])/.test(selector);
const isPseudo = (selector: string) => /::?(before|after|hover|focus|active|focus-visible|focus-within)\b/.test(selector);

const effective = (predicate: (selector: string) => boolean, property: string, phoneOnly = false): string | null => {
  let value: string | null = null;
  for (const rule of rules) {
    if (phoneOnly && !onPhone(rule)) continue;
    if (!rule.selectors.some(predicate)) continue;
    const decls = declarations(rule.body);
    if (decls.has(property)) value = decls.get(property)!;
  }
  return value;
};

const atRest = (selector: string) => matchesButton(selector) && !isPseudo(selector);

const lengthPx = (value: string | null | undefined): number => {
  if (!value) return 0;
  const match = value.match(/(-?[\d.]+)\s*(px|rem|em)\b/i);
  if (!match) return 0;
  return Number(match[1]) * (match[2]!.toLowerCase() === 'px' ? 1 : 16);
};

const visibleBorder = (): boolean => {
  const border = effective(atRest, 'border');
  const widthValue = effective(atRest, 'border-width');
  const styleValue = effective(atRest, 'border-style');
  const colorValue = effective(atRest, 'border-color');

  if (border !== null) {
    if (/\bnone\b|\bhidden\b/.test(border)) return false;
    const width = lengthPx(border);
    const style = /\b(solid|dashed|dotted|double|groove|ridge|inset|outset)\b/i.test(border);
    const transparent = /\btransparent\b/i.test(border) && !/currentcolor|color-mix/i.test(border);
    return width > 0 && style && !transparent;
  }

  const style = styleValue?.toLowerCase() ?? 'none';
  if (style === 'none' || style === 'hidden') return false;
  const width = widthValue ? lengthPx(widthValue) : 3;
  const color = colorValue?.toLowerCase() ?? '';
  return width > 0 && color !== 'transparent';
};

const visibleBackground = (): boolean => {
  const background = effective(atRest, 'background') ?? effective(atRest, 'background-color');
  if (!background) return false;
  const value = background.trim().toLowerCase();
  // minifiers write `background: transparent` as `background: 0 0`
  if (/^(none|transparent|0|0 0)$/.test(value)) return false;
  if (/^rgba?\([^)]*[,/]\s*0\s*\)$/.test(value)) return false;
  return true;
};

const visibleShadow = (): boolean => {
  const shadow = effective(atRest, 'box-shadow');
  if (!shadow) return false;
  return !/^none$/i.test(shadow.trim());
};

const buttonSize = (axis: 'width' | 'height'): number =>
  Math.max(
    lengthPx(effective(atRest, axis)),
    lengthPx(effective(atRest, `min-${axis}`)),
  );

const inset = (property: string): number => {
  const value = effective(
    (selector) => matchesButton(selector) && /::?(before|after)/.test(selector),
    property,
    true,
  );
  return lengthPx(value);
};

/** The hit area of the icon: the button's own box, or an absolutely positioned ::before/::after. */
const hitArea = (axis: 'width' | 'height') => {
  const own = buttonSize(axis);
  if (own >= 44) return own;

  const pseudo = rules.some(
    (rule) => onPhone(rule) && rule.selectors.some((selector) => matchesButton(selector) && /::?(before|after)/.test(selector)),
  );
  if (!pseudo) return own;

  const position = effective(
    (selector) => matchesButton(selector) && /::?(before|after)/.test(selector),
    'position',
    true,
  );
  if (position !== 'absolute' && position !== 'fixed') return own;

  const shorthand = effective(
    (selector) => matchesButton(selector) && /::?(before|after)/.test(selector),
    'inset',
    true,
  );
  let low = 0;
  let high = 0;
  if (shorthand) {
    const values = (shorthand.match(/-?[\d.]+(?:px|rem|em)/gi) ?? []).map(lengthPx);
    if (values.length === 1) [low, high] = [values[0]!, values[0]!];
    else if (values.length === 2) [low, high] = [values[1]!, values[1]!];
    else if (values.length === 4) [low, high] = [values[3]!, values[1]!];
  } else {
    low = inset(axis === 'width' ? 'left' : 'top');
    high = inset(axis === 'width' ? 'right' : 'bottom');
  }
  return own + Math.abs(low) + Math.abs(high);
};

const outlineWidth = (): number => {
  const outline = effective(
    (selector) => matchesButton(selector) && /(:focus-visible|:focus\b)/.test(selector),
    'outline',
  );
  if (outline !== null) {
    if (/\bnone\b|\b0\b(?!\s*px)/.test(outline) && !/\d+px/.test(outline)) return 0;
    if (/\bnone\b/.test(outline)) return 0;
    return lengthPx(outline);
  }
  const width = effective(
    (selector) => matchesButton(selector) && /(:focus-visible|:focus\b)/.test(selector),
    'outline-width',
  );
  const style = effective(
    (selector) => matchesButton(selector) && /(:focus-visible|:focus\b)/.test(selector),
    'outline-style',
  );
  if (!width || !style || /none|hidden/i.test(style)) return 0;
  return lengthPx(width);
};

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

let rules: Rule[] = [];

beforeAll(() => {
  rules = parseCss(css);
});

// ---- tests --------------------------------------------------------------------------------------

describe('#27 the copy button is a discreet about-16 px icon', () => {
  it('shows only one inline SVG icon and keeps its accessible name, in French and English', () => {
    expect(pagesWithButtons().length, 'no page has a copy button').toBe(4);
    for (const page of pagesWithButtons()) {
      for (const button of copyButtons(page.html)) {
        const label = attr(button.attrs, 'aria-label');
        expect(label, `${page.url}: the button lost its label`).toBe(LABEL[page.lang]);
        expect(attr(button.attrs, 'type'), `${page.url}: not a real button`).toBe('button');
        expect(hasAttr(button.attrs, 'hidden'), `${page.url}: the button is hidden`).toBe(false);

        const icons = [...button.inner.matchAll(/<svg\b([^>]*)>/gi)];
        expect(icons.length, `${page.url}: the button does not show exactly one SVG icon`).toBe(1);
        expect(attr(icons[0]![1], 'aria-hidden'), `${page.url}: the icon is not decorative`).toBe('true');

        // only the icon is visible: remove the SVG, no text is left in the button
        const withoutSvg = button.inner.replace(/<svg\b[\s\S]*?<\/svg>/gi, '');
        expect(norm(withoutSvg.replace(/<[^>]+>/g, '')), `${page.url}: the button still shows text`).toBe('');

        const width = Number(attr(icons[0]![1], 'width'));
        const height = Number(attr(icons[0]![1], 'height'));
        const cssWidth = lengthPx(effective((selector) => /\.copy-email-button\b/.test(selector) && /\bsvg\b/.test(selector), 'width'));
        const cssHeight = lengthPx(effective((selector) => /\.copy-email-button\b/.test(selector) && /\bsvg\b/.test(selector), 'height'));
        const size = Math.max(Number.isFinite(width) ? width : 0, cssWidth);
        expect(size, `${page.url}: the icon is not about 16 px`).toBeGreaterThanOrEqual(14);
        expect(size, `${page.url}: the icon is not about 16 px`).toBeLessThanOrEqual(18);
        expect(Math.max(Number.isFinite(height) ? height : 0, cssHeight), `${page.url}: the icon is not about 16 px`).toBeGreaterThanOrEqual(14);
      }
    }
  });

  it('has no visible box at rest and still offers a 44 × 44 px target next to the link', () => {
    expect(rules.length, 'the built site has no CSS').toBeGreaterThan(0);
    expect(visibleBorder(), 'the button still draws a border at rest').toBe(false);
    expect(visibleBackground(), 'the button still paints a background at rest').toBe(false);
    expect(visibleShadow(), 'the button still has a shadow at rest').toBe(false);

    expect(hitArea('width'), 'the clickable area is narrower than 44 px').toBeGreaterThanOrEqual(44);
    expect(hitArea('height'), 'the clickable area is shorter than 44 px').toBeGreaterThanOrEqual(44);

    const wrapper = (property: string) => effective(matchesWrapper, property);
    expect(wrapper('display'), 'the button is no longer next to the e-mail link').toMatch(/inline-flex|flex/);
    expect(wrapper('max-width'), 'the block can overflow its parent').toMatch(/100%|100vw/);
    expect(wrapper('min-width'), 'the block cannot shrink').toBe('0');
    expect(wrapper('flex-wrap'), 'the e-mail link cannot wrap on a narrow phone').toBe('wrap');

    for (const page of pagesWithButtons()) {
      for (const button of copyButtons(page.html)) {
        const before = page.html.slice(0, button.start);
        const link = [...before.matchAll(/<a\b([^>]*)>[\s\S]*?<\/a>/gi)].at(-1);
        expect(link, `${page.url}: the button is not next to a link`).toBeDefined();
        expect(attr(link![1]!, 'href'), `${page.url}: the button is not next to the e-mail link`).toMatch(/^mailto:/);
        expect(link![0].includes('data-copy-email'), `${page.url}: the button is inside the link`).toBe(false);
      }
    }
  });
});

describe('#27 the keyboard focus is visible', () => {
  it('draws an outline of at least 2 px on :focus-visible', () => {
    const outline = effective(
      (selector) => matchesButton(selector) && /(:focus-visible|:focus\b)/.test(selector),
      'outline',
    );
    expect(outline, 'no focus outline').not.toBeNull();
    expect(outline!.toLowerCase(), 'the focus outline is removed').not.toMatch(/\bnone\b/);
    expect(outlineWidth(), 'the focus outline is thinner than 2 px').toBeGreaterThanOrEqual(2);
    expect(outline!, 'the focus outline is transparent').not.toMatch(/transparent/i);
    expect(outline!, 'no visible outline style').toMatch(/\b(solid|dashed|dotted|double)\b/i);
  });
});

describe('#27 the confirmation stays discreet and never shifts the layout', () => {
  it('is a live 11–12 px status, out of the normal flow and capped for a 320 px screen', () => {
    const position = effective(matchesStatus, 'position');
    expect(position, 'the confirmation is still in the normal flow').toMatch(/absolute|fixed/);
    expect(effective(matchesStatus, 'pointer-events'), 'the confirmation can block a click').toBe('none');

    const font = effective(matchesStatus, 'font-size') ?? effective(matchesStatus, 'font');
    expect(font, 'the confirmation has no font size').not.toBeNull();
    const size = lengthPx(font!.match(/[\d.]+(?:px|rem|em)/)?.[0] ?? null);
    expect(size, 'the confirmation is smaller or larger than 11–12 px').toBeGreaterThanOrEqual(11);
    expect(size, 'the confirmation is smaller or larger than 11–12 px').toBeLessThanOrEqual(12);

    const maxWidth = effective(matchesStatus, 'max-width');
    expect(maxWidth, 'the confirmation has no width cap on a phone').not.toBeNull();
    const capped =
      /vw|%|calc\(/i.test(maxWidth!) || (lengthPx(maxWidth) > 0 && lengthPx(maxWidth) <= 320);
    expect(capped, 'the confirmation can overflow a 320 px screen').toBe(true);

    const wrap = effective(matchesStatus, 'white-space');
    if (wrap) expect(wrap, 'the confirmation cannot wrap').toMatch(/normal|pre-wrap|break-spaces/);

    if (position === 'absolute') {
      expect(effective(matchesWrapper, 'position'), 'the absolute confirmation has no positioned container').toBe('relative');
    }

    // every copy box stays within a phone width
    for (const rule of rules) {
      if (!rule.selectors.some((selector) => matchesButton(selector) || matchesStatus(selector) || matchesWrapper(selector))) continue;
      for (const prop of ['width', 'min-width', 'max-width']) {
        const value = declarations(rule.body).get(prop);
        if (!value) continue;
        expect(lengthPx(value), `${rule.selectors.join(', ')}: ${prop} is wider than 320 px`).toBeLessThanOrEqual(320);
      }
    }

    // the markup still wires the live status, with the localized confirmation
    for (const page of pagesWithButtons()) {
      for (const button of copyButtons(page.html)) {
        const describedBy = attr(button.attrs, 'aria-describedby');
        expect(describedBy, `${page.url}: the button has no status`).toBeTruthy();
        const status = page.html.match(
          new RegExp(`<([a-z][a-z0-9-]*)\\b([^>]*\\bid="${describedBy!.split(/\\s+/)[0]}"[^>]*)>`),
        );
        expect(status, `${page.url}: the status is missing`).not.toBeNull();
        expect(attr(status![2], 'role'), `${page.url}: the confirmation is not announced`).toBe('status');
        expect(attr(status![2], 'aria-live'), `${page.url}: the confirmation is not live`).toBe('polite');
        expect(attr(status![2], 'data-copied'), `${page.url}: no localized confirmation`).toBeTruthy();
      }
    }
  });
});
