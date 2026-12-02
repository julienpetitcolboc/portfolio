// Acceptance tests for issue #39: the home intro and footer e-mail line up with the
// neighbouring links, and those two rows no longer carry a copy button.
//
// Contract:
//   - on / and /en/, the mailto inside .hc-reach and inside .hc-foot is
//     mailto:julien.petitcolboc@gmail.com, its text is that address, and no copy
//     button follows it or sits in the row;
//   - on /cv/ and /en/cv/, and on the home HUD (.hud.br), a copy button is still the
//     element right after the mailto, with the #11 name, status and in-flow rules;
//   - the command palette still announces its copy action and does not open the mail
//     app from that action; pages that still have a copy button still ship the script;
//   - guards.yml still skips only the #36 deletions, plus a deletion ($1 == "D") of
//     files under tests/acceptance/11/. Any other test modify, rename or delete fails.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const OUT = join(ROOT, 'node_modules', '.cache', 'acceptance-39-dist');
const GUARDS = join(tmpdir(), 'acceptance-39-guards');
const ADDRESS = 'julien.petitcolboc@gmail.com';
const MAILTO = `mailto:${ADDRESS}`;
const LABEL = { fr: "Copier l'adresse e-mail", en: 'Copy email address' } as const;
const COPY = 'data-copy-email';
const STATUS = 'data-copy-email-status';

type Lang = 'fr' | 'en';
type Page = { url: string; lang: Lang; html: string };
type Span = { start: number; end: number; html: string };
type Mail = { attrs: string; href: string; address: string; text: string; start: number; end: number };

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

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

const stripNoscript = (html: string) => html.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '');

const classTokens = (classAttr: string) => classAttr.split(/\s+/).filter(Boolean);

const hasClass = (classAttr: string, name: string) => {
  const tokens = classTokens(classAttr);
  return name.split(/\s+/).every((token) => tokens.includes(token));
};

const elementEnd = (html: string, tag: string, openEnd: number) => {
  const token = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  token.lastIndex = openEnd;
  let depth = 1;
  let match: RegExpExecArray | null;
  while ((match = token.exec(html))) {
    if (/\/\s*>$/.test(match[0])) continue;
    depth += match[1] === '/' ? -1 : 1;
    if (depth === 0) return match.index + match[0].length;
  }
  return -1;
};

const elementsByClass = (html: string, className: string): Span[] => {
  const found: Span[] = [];
  const open = /<([a-z][a-z0-9-]*)\b([^>]*)>/gi;
  let match: RegExpExecArray | null;
  while ((match = open.exec(html))) {
    const classAttr = attr(match[2] ?? '', 'class');
    if (!classAttr || !hasClass(classAttr, className)) continue;
    const tag = match[1]!.toLowerCase();
    const start = match.index;
    const end = elementEnd(html, tag, start + match[0].length);
    if (end < 0) continue;
    found.push({ start, end, html: html.slice(start, end) });
    open.lastIndex = end;
  }
  return found;
};

const mailtos = (html: string): Mail[] =>
  [...stripNoscript(html).matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].flatMap((match) => {
    const href = attr(match[1] ?? '', 'href') ?? '';
    if (!/^mailto:/i.test(href)) return [];
    return [
      {
        attrs: match[1] ?? '',
        href,
        address: decode(href.slice('mailto:'.length).split('?')[0] ?? ''),
        text: norm((match[2] ?? '').replace(/<[^>]+>/g, '')),
        start: match.index ?? 0,
        end: (match.index ?? 0) + match[0].length,
      },
    ];
  });

const nextElement = (html: string, from: number) => {
  const rest = html.slice(from).replace(/^(?:\s+|<!--[\s\S]*?-->)+/, '');
  const match = rest.match(/^<([a-z][a-z0-9-]*)\b([^>]*)>/i);
  return match ? { tag: match[1]!.toLowerCase(), attrs: match[2] ?? '' } : null;
};

const inside = (spans: Span[], index: number) => spans.some((span) => index >= span.start && index < span.end);

let pages: Page[] = [];

const pageAt = (url: string) => {
  const page = pages.find((candidate) => candidate.url === url);
  expect(page, `${url} was not built`).toBeDefined();
  return page!;
};

beforeAll(() => {
  rmSync(OUT, { recursive: true, force: true });
  execFileSync('npx', ['astro', 'build', '--outDir', OUT], { cwd: ROOT, stdio: 'pipe' });
  pages = walk(OUT)
    .filter((file) => file.endsWith('.html'))
    .map((file) => {
      const url = '/' + relative(OUT, file).replace(/index\.html$/, '').replace(/\.html$/, '');
      return {
        url,
        lang: url.startsWith('/en/') || url === '/en' ? 'en' : 'fr',
        html: readFileSync(file, 'utf8'),
      } as Page;
    });
}, 180_000);

afterAll(() => {
  rmSync(OUT, { recursive: true, force: true });
  rmSync(GUARDS, { recursive: true, force: true });
});

const homeRows = (html: string) => [...elementsByClass(html, 'hc-reach'), ...elementsByClass(html, 'hc-foot')];

const rowMails = (page: Page, className: string) => {
  const spans = elementsByClass(page.html, className);
  expect(spans, `${page.url}: missing .${className}`).toHaveLength(1);
  return mailtos(page.html).filter((link) => inside(spans, link.start));
};

const expectCopyButton = (page: Page, link: Mail) => {
  const next = nextElement(page.html, link.end);
  expect(next, `${page.url}: nothing follows ${link.address}`).not.toBeNull();
  expect(next!.tag, `${page.url}: the element after the mailto is not the copy button`).toBe('button');
  expect(attr(next!.attrs, 'type')?.toLowerCase(), `${page.url}: the copy control is not type=button`).toBe('button');
  expect(attr(next!.attrs, COPY), `${page.url}: the copy button has the wrong address`).toBe(link.address);
  expect(attr(next!.attrs, 'aria-label'), `${page.url}: the copy button is not announced as expected`).toBe(LABEL[page.lang]);
  expect(hasAttr(next!.attrs, 'hidden'), `${page.url}: the copy button is hidden`).toBe(false);
  expect(attr(next!.attrs, 'aria-hidden'), `${page.url}: the copy button is hidden from screen readers`).toBeNull();
  expect(attr(next!.attrs, 'tabindex'), `${page.url}: the copy button is not reachable with the keyboard`).not.toBe('-1');

  const describedBy = attr(next!.attrs, 'aria-describedby');
  expect(describedBy, `${page.url}: the copy button has no aria-describedby`).toBeTruthy();
  const statusId = describedBy!.split(/\s+/)[0]!;
  const status = page.html.match(new RegExp(`<([a-z][a-z0-9-]*)\\b([^>]*\\bid="${statusId}"[^>]*)>`, 'i'));
  expect(status, `${page.url}: aria-describedby does not point to an element`).not.toBeNull();
  expect(attr(status![2]!, 'role'), `${page.url}: the confirmation is not a status`).toBe('status');
  expect(attr(status![2]!, 'aria-live'), `${page.url}: the confirmation is not a live region`).toBe('polite');
  expect(hasAttr(status![2]!, STATUS), `${page.url}: the confirmation is not marked ${STATUS}`).toBe(true);
  const close = page.html.indexOf(`</${status![1]!.toLowerCase()}>`, status!.index! + status![0].length);
  const inner = close === -1 ? '' : page.html.slice(status!.index! + status![0].length, close);
  expect(norm(inner.replace(/<[^>]+>/g, '')), `${page.url}: the confirmation is not empty`).toBe('');
  const copied = attr(status![2]!, 'data-copied') ?? '';
  expect(copied, `${page.url}: no confirmation text`).toBeTruthy();
  if (page.lang === 'fr') {
    expect(copied, `${page.url}: French confirmation expected`).toMatch(/copi/i);
    expect(copied, `${page.url}: French confirmation expected`).toMatch(/e-?mail/i);
  } else {
    expect(copied, `${page.url}: English confirmation expected`).toMatch(/copied/i);
    expect(copied, `${page.url}: English confirmation expected`).toMatch(/e-?mail/i);
  }
  return copied;
};

describe('#39 the home intro and footer e-mail has no copy button', () => {
  it('keeps mailto:julien.petitcolboc@gmail.com and nothing to copy it, in French and English', () => {
    for (const url of ['/', '/en/'] as const) {
      const page = pageAt(url);
      for (const className of ['hc-reach', 'hc-foot'] as const) {
        const links = rowMails(page, className);
        expect(links, `${url} .${className}: expected one e-mail`).toHaveLength(1);
        const link = links[0]!;
        expect(link.address, `${url} .${className}`).toBe(ADDRESS);
        expect(link.href.split('?')[0], `${url} .${className}`).toBe(MAILTO);
        expect(link.text, `${url} .${className}: the visible text is not the address`).toBe(ADDRESS);
        const next = nextElement(page.html, link.end);
        expect(next?.tag, `${url} .${className}: a copy button follows the mailto`).not.toBe('button');
        const row = elementsByClass(page.html, className)[0]!;
        expect(row.html, `${url} .${className}: a copy button is still in the row`).not.toMatch(/data-copy-email|<button\b/i);
      }
    }
  });
});

describe('#39 the CV page and the home HUD keep the copy button', () => {
  it('places the button immediately after the mailto on /cv/ and /en/cv/', () => {
    const seen: Record<Lang, string[]> = { fr: [], en: [] };
    for (const url of ['/cv/', '/en/cv/'] as const) {
      const page = pageAt(url);
      const links = mailtos(page.html);
      expect(links.length, `${url}: no e-mail link`).toBeGreaterThan(0);
      for (const link of links) {
        expect(link.address, url).toBe(ADDRESS);
        expect(link.text, `${url}: the CV shows the address`).toBe(ADDRESS);
        seen[page.lang].push(expectCopyButton(page, link));
      }
    }
    expect(seen.fr[0], 'French and English share the same confirmation').not.toBe(seen.en[0]);
  });

  it('places the button immediately after the HUD contact mailto on / and /en/', () => {
    for (const url of ['/', '/en/'] as const) {
      const page = pageAt(url);
      const hud = elementsByClass(page.html, 'hud br');
      expect(hud, `${url}: no HUD contact row`).toHaveLength(1);
      const links = mailtos(page.html).filter((link) => inside(hud, link.start));
      expect(links, `${url}: the HUD lost its e-mail`).toHaveLength(1);
      expect(links[0]!.address, url).toBe(ADDRESS);
      expect(links[0]!.text, `${url}: the HUD contact label changed`).toBe('Contact');
      expectCopyButton(page, links[0]!);
      const rows = homeRows(page.html);
      const elsewhere = mailtos(page.html).filter((link) => !inside(rows, link.start) && !inside(hud, link.start));
      expect(elsewhere, `${url}: an e-mail outside the rows and the HUD has no pinned button`).toHaveLength(0);
    }
  });

  it('keeps each remaining copy button in the normal flow', () => {
    const css = walk(OUT)
      .filter((file) => file.endsWith('.css'))
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
      selectors: match[1]!.split(',').map((selector) => selector.trim()),
      block: match[2]!,
    }));
    const outOfFlow = /(?:^|;)\s*position\s*:\s*(?:absolute|fixed|sticky)\b/i;
    const negativeMargin = /(?:^|;)\s*margin(?:-[a-z]+)?\s*:\s*[^;]*-\d/i;
    let checked = 0;
    for (const page of pages) {
      for (const link of mailtos(page.html)) {
        const next = nextElement(page.html, link.end);
        if (next?.tag !== 'button' || !hasAttr(next.attrs, COPY)) continue;
        checked++;
        expect(attr(next.attrs, 'style') ?? '', `${page.url}: the copy button is positioned out of the flow`).not.toMatch(outOfFlow);
        expect(attr(next.attrs, 'style') ?? '', `${page.url}: the copy button has a negative margin`).not.toMatch(negativeMargin);
        const classes = (attr(next.attrs, 'class') ?? '').split(/\s+/).filter((name) => name && !name.startsWith('astro-'));
        for (const rule of rules) {
          const matches = rule.selectors.some(
            (selector) =>
              selector.includes(`[${COPY}]`) ||
              classes.some((name) => new RegExp(`\\.${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(selector)),
          );
          if (!matches) continue;
          expect(rule.block, `${page.url}: a CSS rule puts the copy button out of the flow`).not.toMatch(outOfFlow);
          expect(rule.block, `${page.url}: a CSS rule uses a negative margin on the copy button`).not.toMatch(negativeMargin);
        }
      }
    }
    expect(checked, 'no copy button left on the CV or the HUD').toBeGreaterThan(0);
  });
});

describe('#39 the command palette keeps its copy action', () => {
  const paletteOf = (page: Page) => {
    const dialog = page.html.match(/<dialog\b[^>]*class="[^"]*cmdk[^"]*"[^>]*>([\s\S]*?)<\/dialog>/i);
    expect(dialog, `${page.url}: no command palette`).not.toBeNull();
    return dialog![0];
  };

  it('announces the copy item in the page language and keeps a live status', () => {
    const urls = pages.filter((page) => /<dialog\b[^>]*class="[^"]*cmdk/i.test(page.html)).map((page) => page.url).sort();
    expect(urls).toEqual(['/', '/en/']);
    for (const url of ['/', '/en/'] as const) {
      const page = pageAt(url);
      const palette = paletteOf(page);
      const item = palette.match(/<([a-z][a-z0-9-]*)\b([^>]*\bdata-action="copy-email"[^>]*)>/i);
      expect(item, `${url}: the palette has no copy item`).not.toBeNull();
      expect(attr(item![2]!, 'aria-label'), `${url}: the palette copy item is not announced as expected`).toBe(LABEL[page.lang]);
      expect(palette, `${url}: the palette no longer links to the e-mail address`).toMatch(/\bdata-href="mailto:/i);
      const status = palette.match(/<([a-z][a-z0-9-]*)\b([^>]*\bdata-cmdk-status\b[^>]*)>/i);
      expect(status, `${url}: the palette has no status region`).not.toBeNull();
      expect(attr(status![2]!, 'role'), `${url}: the palette status is not announced`).toBe('status');
      expect(attr(status![2]!, 'aria-live'), `${url}: the palette status is not live`).toBe('polite');
    }
  });

  it('does not open the mail app from the copy action, and still selects the address when copying fails', () => {
    const palette = read('src/scripts/command-palette.ts');
    expect(palette, 'no command palette script').not.toBe('');
    expect(palette, 'a refused clipboard still opens the mail app').not.toMatch(/location\.href\s*=\s*`?mailto:/);
    const delays = [...palette.matchAll(/setTimeout\([\s\S]{0,160}?,\s*(\d+)\s*\)/g)].map((match) => Number(match[1]));
    expect(delays.some((delay) => delay >= 1500 && delay <= 2500), 'the palette confirmation does not last about two seconds').toBe(true);
    const shared = read('src/scripts/copy-email.ts');
    expect(shared, 'initCopyEmail is gone').toMatch(/export const initCopyEmail/);
    expect(`${palette}\n${shared}`, 'nothing selects the address for a manual copy').toMatch(/getSelection\s*\(|selectNodeContents|\.select\s*\(/);
  });
});

describe('#39 pages that still have a copy button ship the copy script', () => {
  it('wires clipboard code on the home and CV pages', () => {
    const collect = (html: string) => {
      const seen = new Set<string>();
      const resolveRef = (base: string, ref: string) => (ref.startsWith('/_astro/') ? join(OUT, ref) : resolve(base, ref));
      const queue: string[] = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/gi)].map((match) => match[1]!);
      while (queue.length > 0) {
        const ref = queue.pop()!;
        const file = ref.startsWith('/_astro/') ? join(OUT, ref) : ref.startsWith(OUT) ? ref : resolve(OUT, ref);
        if (!file.startsWith(OUT) || seen.has(file) || !existsSync(file)) continue;
        seen.add(file);
        const js = readFileSync(file, 'utf8');
        for (const match of js.matchAll(/(?:from\s*|import\s*\()\s*["']([^"']+\.js)["']/g)) {
          queue.push(resolveRef(dirname(file), match[1]!));
        }
      }
      return [...seen].map((file) => readFileSync(file, 'utf8')).join('\n');
    };

    const withButton = pages.filter((page) => page.html.includes(COPY));
    expect(withButton.map((page) => page.url).sort()).toEqual(['/', '/cv/', '/en/', '/en/cv/']);
    for (const page of withButton) {
      const js = collect(page.html);
      expect(js, `${page.url}: no clipboard code`).toMatch(/clipboard|writeText/);
      expect(js, `${page.url}: the copy buttons are not wired to any script`).toMatch(/data-copy-email|copyEmail/);
    }
  });
});

describe('#39 guards accepts deleting tests/acceptance/11 and refuses every other locked-test change', () => {
  it('skips only a deletion under tests/acceptance/11/, and still skips only the #36 deletions', () => {
    const workflow = read('.github/workflows/guards.yml');
    expect(workflow, 'the #36 exception was dropped').toContain('tests\\/acceptance\\/(18|19)\\/');
    expect(workflow, 'the #39 exception was dropped').toContain('tests\\/acceptance\\/11\\/');
    expect(workflow, 'the error message does not name the #39 exception').toContain(
      'only the #39 exception may delete tests/acceptance/11/',
    );

    const lines = workflow.split('\n');
    const diffLine = lines.findIndex((line) => line.includes('--diff-filter=MDRT'));
    expect(diffLine, 'guards has no locked-tests diff').toBeGreaterThanOrEqual(0);
    let runLine = diffLine;
    while (runLine >= 0 && !lines[runLine]!.trim().startsWith('run: |')) runLine--;
    expect(runLine, 'guards has no locked-tests run block').toBeGreaterThanOrEqual(0);
    const indent = (lines[runLine + 1]!.match(/^\s*/)?.[0] ?? '').length;
    const block: string[] = [];
    for (let index = runLine + 1; index < lines.length; index++) {
      const line = lines[index]!;
      if (line.trim() === '') {
        block.push('');
        continue;
      }
      const leading = line.match(/^\s*/)?.[0].length ?? 0;
      if (leading < indent) break;
      block.push(line.slice(indent));
    }
    const script = block.join('\n').replace(/\$\{\{\s*github\.base_ref\s*\}\}/g, 'base');
    expect(script, 'guards script not found').toContain('--diff-filter=MDRT');
    expect(script, 'the #11 skip is not limited to deletions').toContain('$1 == "D" && $2 ~ /^tests\\/acceptance\\/11\\//');

    rmSync(GUARDS, { recursive: true, force: true });
    mkdirSync(GUARDS, { recursive: true });
    const git = (args: string[]) => execFileSync('git', args, { cwd: GUARDS, stdio: 'pipe' });
    const write = (path: string, content: string) => {
      mkdirSync(dirname(join(GUARDS, path)), { recursive: true });
      writeFileSync(join(GUARDS, path), content);
    };
    git(['init', '-q']);
    git(['config', 'user.email', 'acceptance@example.test']);
    git(['config', 'user.name', 'Acceptance']);
    git(['config', 'commit.gpgsign', 'false']);
    write('tests/acceptance/11/copy-email.test.ts', '11\n');
    write('tests/acceptance/18/old.test.ts', '18\n');
    write('tests/acceptance/19/old.test.ts', '19\n');
    write('tests/acceptance/27/copy-email-style.test.ts', '27\n');
    write('tests/acceptance/30/locked.test.ts', '30\n');
    write('tests/share.test.ts', 'share\n');
    write('tests/fit-cell.test.ts', 'fit\n');
    git(['add', '-A']);
    git(['commit', '-qm', 'base']);
    git(['tag', 'base']);
    git(['update-ref', 'refs/remotes/origin/base', 'base']);

    const run = (name: string, change: () => void) => {
      git(['checkout', '-q', '-B', name, 'base']);
      change();
      git(['add', '-A']);
      git(['commit', '-qm', name]);
      return spawnSync('bash', ['-c', script], {
        cwd: GUARDS,
        encoding: 'utf8',
        env: { ...process.env, GITHUB_BASE_REF: 'base' },
      }).status ?? -1;
    };

    expect(run('delete-11', () => rmSync(join(GUARDS, 'tests/acceptance/11'), { recursive: true })), 'deleting tests/acceptance/11/ must be allowed').toBe(0);
    expect(
      run('delete-18-19', () => {
        rmSync(join(GUARDS, 'tests/acceptance/18'), { recursive: true });
        rmSync(join(GUARDS, 'tests/acceptance/19'), { recursive: true });
      }),
      'deleting tests/acceptance/18 and 19 must stay allowed',
    ).toBe(0);
    expect(run('delete-11-and-18', () => {
      rmSync(join(GUARDS, 'tests/acceptance/11'), { recursive: true });
      rmSync(join(GUARDS, 'tests/acceptance/18'), { recursive: true });
    }), 'the #36 and #39 deletions must be allowed together').toBe(0);
    expect(run('modify-11', () => write('tests/acceptance/11/copy-email.test.ts', 'changed\n')), 'modifying tests/acceptance/11/ must be refused').not.toBe(0);
    expect(
      run('rename-11', () => git(['mv', 'tests/acceptance/11/copy-email.test.ts', 'tests/acceptance/11/renamed.test.ts'])),
      'renaming a file under tests/acceptance/11/ must be refused',
    ).not.toBe(0);
    expect(run('delete-27', () => rmSync(join(GUARDS, 'tests/acceptance/27/copy-email-style.test.ts'))), 'deleting another acceptance test must be refused').not.toBe(0);
    expect(run('modify-30', () => write('tests/acceptance/30/locked.test.ts', 'changed\n'))).not.toBe(0);
    expect(run('delete-11-modify-30', () => {
      rmSync(join(GUARDS, 'tests/acceptance/11'), { recursive: true });
      write('tests/acceptance/30/locked.test.ts', 'changed\n');
    }), 'a #39 deletion combined with another test edit must be refused').not.toBe(0);
    expect(run('modify-share', () => write('tests/share.test.ts', 'changed\n')), 'modifying tests/share.test.ts must stay refused').not.toBe(0);
  });
});
