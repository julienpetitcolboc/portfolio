// Acceptance tests for issue #39: the home e-mail link loses its copy button and lines up with
// the other links, while the CV pages keep their copy button.
//
// Contract the tests pin:
//   - on `/` and `/en/`, the e-mail links of the intro (`.hc-reach`) and the footer (`.hc-foot`)
//     are plain `mailto:` links: no copy button follows them, in French and in English;
//   - `/cv/` and `/en/cv/` still show a copy button for the e-mail address;
//   - at 1280 px wide, the top and the vertical centre of the intro e-mail link's box differ by at
//     most 1 px from the CV (PDF), GitHub and LinkedIn links, and the footer e-mail link from the
//     GitHub and LinkedIn links;
//   - a click on either e-mail link requests `mailto:julien.petitcolboc@gmail.com`.
//
// The layout is measured in a real browser: the built site is served by a local static server and
// opened in a headless Chrome/Chromium through its DevTools protocol, with no extra dependency.
// Set CHROME_PATH when the browser is not at a usual location.
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const OUT = join(ROOT, 'node_modules', '.cache', 'acceptance-39-dist');
const PROFILE = join(ROOT, 'node_modules', '.cache', 'acceptance-39-chrome');
const EMAIL = 'julien.petitcolboc@gmail.com';
const MAILTO = `mailto:${EMAIL}`;
const HOMES = ['/', '/en/'] as const;
const CVS = ['/cv/', '/en/cv/'] as const;

type Page = { url: string; html: string };
type Box = { top: number; height: number; center: number; width: number; text: string; href: string };
type HomeBoxes = {
  email: Box;
  intro: Box[];
  footerEmail: Box;
  footer: Box[];
};

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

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
  const match = attrs.match(
    new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'),
  );
  return match ? decode(match[1] ?? match[2] ?? match[3] ?? '') : null;
};

/** The `<p class="hc-reach">` or `<footer class="hc-foot">` block of a built home page. */
const homeBlock = (html: string, name: 'hc-reach' | 'hc-foot'): string => {
  const tag = name === 'hc-reach' ? 'p' : 'footer';
  const start = html.search(new RegExp(`<${tag}\\b[^>]*class="[^"]*\\b${name}\\b`, 'i'));
  expect(start, `no .${name} block`).toBeGreaterThanOrEqual(0);
  const end = html.indexOf(`</${tag}>`, start);
  expect(end, `.${name} is not closed`).toBeGreaterThan(start);
  return html.slice(start, end + tag.length + 3);
};

const mailtoLinks = (html: string): { attrs: string; address: string }[] =>
  [...html.matchAll(/<a\b([^>]*)>/gi)]
    .map((match) => ({ attrs: match[1]!, href: attr(match[1]!, 'href') ?? '' }))
    .filter((link) => /^mailto:/i.test(link.href))
    .map((link) => ({
      attrs: link.attrs,
      address: decodeURIComponent(link.href.slice('mailto:'.length).split('?')[0]!),
    }));

const copyButtons = (html: string): string[] =>
  [...html.matchAll(/<button\b([^>]*\bdata-copy-email\b[^>]*)>/gi)].map((match) => match[1]!);

let pages: Page[] = [];

beforeAll(() => {
  rmSync(OUT, { recursive: true, force: true });
  execFileSync('npx', ['astro', 'build', '--outDir', OUT], {
    cwd: ROOT,
    stdio: 'pipe',
    timeout: 180_000,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
  });
  pages = walk(OUT)
    .filter((file) => file.endsWith('.html'))
    .map((file) => ({
      url: '/' + relative(OUT, file).replace(/index\.html$/, '').replace(/\.html$/, ''),
      html: readFileSync(file, 'utf8'),
    }));
}, 180_000);

afterAll(() => rmSync(OUT, { recursive: true, force: true }));

const pageAt = (url: string): Page => {
  const page = pages.find((candidate) => candidate.url === url);
  expect(page, `${url} was not built`).toBeDefined();
  return page!;
};

// ---- markup ---------------------------------------------------------------------------------------

describe('#39 the homes show no copy button beside the e-mail, the CV pages keep theirs', () => {
  it('keeps a single mailto link and no copy button in the intro and footer of both homes', () => {
    for (const url of HOMES) {
      const html = pageAt(url).html;
      for (const name of ['hc-reach', 'hc-foot'] as const) {
        const block = homeBlock(html, name);
        const links = mailtoLinks(block);
        expect(links.length, `${url} .${name}: expected exactly one e-mail link`).toBe(1);
        expect(links[0]!.address, `${url} .${name}: the e-mail address changed`).toBe(EMAIL);
        expect(norm(links[0]!.attrs), `${url} .${name}: the e-mail is no longer a plain mailto link`).not.toMatch(
          /data-copy-email|copy-email/,
        );
        expect(copyButtons(block), `${url} .${name}: a copy button still follows the e-mail link`).toEqual([]);
        expect(block, `${url} .${name}: the copy button markup is still shipped`).not.toMatch(
          /copy-email-button/,
        );
      }
    }
  });

  it('still offers the copy button on both CV pages', () => {
    for (const url of CVS) {
      const html = pageAt(url).html;
      const buttons = copyButtons(html);
      expect(buttons.length, `${url}: the e-mail copy button disappeared`).toBe(1);
      expect(attr(buttons[0]!, 'data-copy-email'), `${url}: wrong e-mail on the copy button`).toBe(EMAIL);
      expect(attr(buttons[0]!, 'type')?.toLowerCase(), `${url}: the copy control is not a button`).toBe('button');
      expect(mailtoLinks(html).some((link) => link.address === EMAIL), `${url}: no mailto link left`).toBe(true);
    }
  });
});

// ---- browser --------------------------------------------------------------------------------------

class Cdp {
  private readonly pending = new Map<number, (message: Record<string, any>) => void>();
  private readonly listeners = new Map<string, ((params: Record<string, any>) => void)[]>();
  private nextId = 0;

  private constructor(private readonly socket: WebSocket) {
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as Record<string, any>;
      if (typeof message.id === 'number') {
        this.pending.get(message.id)?.(message);
        this.pending.delete(message.id);
        return;
      }
      const listeners = this.listeners.get(message.method);
      if (!listeners) return;
      for (const listener of [...listeners]) listener(message.params ?? {});
    });
  }

  static async connect(url: string): Promise<Cdp> {
    const socket = new WebSocket(url);
    await new Promise<void>((done, fail) => {
      socket.addEventListener('open', () => done(), { once: true });
      socket.addEventListener('error', () => fail(new Error('cannot connect to the browser')), { once: true });
    });
    return new Cdp(socket);
  }

  send<T = Record<string, any>>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = ++this.nextId;
    return new Promise<T>((done, fail) => {
      this.pending.set(id, (message) => {
        if (message.error) fail(new Error(`${method}: ${message.error.message}`));
        else done(message.result as T);
      });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  waitFor(
    method: string,
    predicate: (params: Record<string, any>) => boolean,
    timeout = 15_000,
  ): Promise<Record<string, any>> {
    return new Promise((done, fail) => {
      const listeners = this.listeners.get(method) ?? [];
      const timer = setTimeout(() => {
        this.listeners.set(method, (this.listeners.get(method) ?? []).filter((item) => item !== listener));
        fail(new Error(`timed out waiting for ${method}`));
      }, timeout);
      const listener = (params: Record<string, any>) => {
        if (!predicate(params)) return;
        clearTimeout(timer);
        this.listeners.set(method, (this.listeners.get(method) ?? []).filter((item) => item !== listener));
        done(params);
      };
      listeners.push(listener);
      this.listeners.set(method, listeners);
    });
  }

  close() {
    this.socket.close();
  }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.pdf': 'application/pdf',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
};

const startServer = (): Promise<{ server: Server; origin: string }> =>
  new Promise((done, fail) => {
    const server = createServer((request, response) => {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
      const file = resolve(OUT, '.' + pathname);
      const candidates =
        pathname.endsWith('/') ? [join(file, 'index.html')] : [file, join(file, 'index.html')];
      const found = candidates.find(
        (candidate) =>
          candidate.startsWith(OUT + sep) && existsSync(candidate) && statSync(candidate).isFile(),
      );
      if (!found) {
        response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        response.end('not found');
        return;
      }
      response.writeHead(200, {
        'content-type': MIME[extname(found)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
      response.end(readFileSync(found));
    });
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') fail(new Error('no server address'));
      else done({ server, origin: `http://127.0.0.1:${address.port}` });
    });
  });

/** First Chrome/Chromium found: CHROME_PATH, usual commands, then the Playwright cache. */
const findChrome = (): string => {
  const explicit = [process.env.CHROME_PATH, process.env.CHROMIUM_PATH].filter(Boolean) as string[];
  for (const path of explicit) if (existsSync(path)) return path;
  for (const path of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (existsSync(path)) return path;
  }
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome']) {
    const result = spawnSync('which', [name], { encoding: 'utf8' });
    if (result.status === 0 && result.stdout.trim()) return result.stdout.trim();
  }
  const cache = join(process.env.HOME ?? '', '.cache', 'ms-playwright');
  if (existsSync(cache)) {
    const versions = readdirSync(cache)
      .filter((name) => name.startsWith('chromium-'))
      .sort()
      .reverse();
    for (const version of versions) {
      for (const path of [
        'chrome-linux/chrome',
        'chrome-linux64/chrome',
        'chrome-linux-arm64/chrome',
        'chrome-headless-shell-linux64/chrome-headless-shell',
        'chrome-linux/headless_shell',
      ]) {
        const candidate = join(cache, version, path);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  throw new Error('No Chrome/Chromium found; set CHROME_PATH to run the layout tests.');
};

const launchChrome = async (): Promise<{ process: ChildProcess; cdp: Cdp }> => {
  const executable = findChrome();
  rmSync(PROFILE, { recursive: true, force: true });
  const child = spawn(
    executable,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--remote-debugging-port=0',
      `--user-data-dir=${PROFILE}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  let stderr = '';
  child.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
  });

  const portFile = join(PROFILE, 'DevToolsActivePort');
  for (let attempt = 0; attempt < 200 && !existsSync(portFile); attempt++) {
    if (child.exitCode !== null) break;
    await sleep(50);
  }
  if (!existsSync(portFile)) {
    child.kill('SIGKILL');
    throw new Error(`the browser did not start: ${stderr.slice(-800)}`);
  }
  const [port] = readFileSync(portFile, 'utf8').trim().split('\n');
  const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as {
    type: string;
    webSocketDebuggerUrl: string;
  }[];
  const target = targets.find((candidate) => candidate.type === 'page');
  if (!target) {
    child.kill('SIGKILL');
    throw new Error('the browser has no page target');
  }
  return { process: child, cdp: await Cdp.connect(target.webSocketDebuggerUrl) };
};

let server: Server | undefined;
let origin = '';
let browser: ChildProcess | undefined;
let cdp: Cdp | undefined;

const navigate = async (path: string): Promise<void> => {
  const loaded = cdp!.waitFor('Page.loadEventFired', () => true);
  await cdp!.send('Page.navigate', { url: origin + path });
  await loaded;
  await cdp!.send('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true });
  await sleep(80);
};

const boxes = async (path: string): Promise<HomeBoxes> => {
  await navigate(path);
  const { result } = await cdp!.send<{
    result: { value: HomeBoxes };
  }>('Runtime.evaluate', {
    expression: `(() => {
      const box = (element) => {
        const rect = element.getBoundingClientRect();
        return {
          top: rect.top,
          height: rect.height,
          center: rect.top + rect.height / 2,
          width: rect.width,
          text: element.textContent.trim(),
          href: element.getAttribute('href') ?? '',
        };
      };
      const email = document.querySelector('.hc-reach a[href^="mailto:"]');
      const footerEmail = document.querySelector('.hc-foot a[href^="mailto:"]');
      if (!email || !footerEmail) return null;
      return {
        email: box(email),
        intro: [...document.querySelectorAll('.hc-reach a')]
          .filter((link) => link !== email)
          .map(box),
        footerEmail: box(footerEmail),
        footer: [...document.querySelectorAll('.hc-foot a')]
          .filter((link) => link !== footerEmail)
          .map(box),
      };
    })()`,
    returnByValue: true,
  });
  expect(result.value, `${path}: e-mail link not found`).not.toBeNull();
  return result.value;
};

const targetLinks = (links: Box[], expected: number): Box[] => {
  const targets = links.filter((link) => /\.pdf(?:[?#]|$)/i.test(link.href) || /github\.com/i.test(link.href) || /linkedin\.com/i.test(link.href));
  expect(targets.length, `expected ${expected} CV/GitHub/LinkedIn links, got ${targets.map((link) => link.href).join(', ')}`).toBe(expected);
  return targets;
};

const expectAligned = (email: Box, target: Box, page: string, where: string) => {
  const name = target.href || target.text;
  expect(
    Math.abs(email.top - target.top),
    `${page} ${where}: the top of the e-mail box is ${(email.top - target.top).toFixed(2)} px away from ${name}`,
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(email.center - target.center),
    `${page} ${where}: the centre of the e-mail box is ${(email.center - target.center).toFixed(2)} px away from ${name}`,
  ).toBeLessThanOrEqual(1);
};

describe('#39 the home e-mail links line up and still open the mail app', () => {
  beforeAll(async () => {
    const started = await startServer();
    server = started.server;
    origin = started.origin;
    const launched = await launchChrome();
    browser = launched.process;
    cdp = launched.cdp;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
  }, 60_000);

  afterAll(async () => {
    cdp?.close();
    if (browser) {
      browser.kill('SIGTERM');
      for (let attempt = 0; attempt < 100 && browser.exitCode === null; attempt++) await sleep(50);
      if (browser.exitCode === null) browser.kill('SIGKILL');
    }
    server?.closeAllConnections?.();
    server?.close();
    rmSync(PROFILE, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }, 30_000);

  it('aligns the intro and footer e-mail boxes with their neighbours at 1280 px', async () => {
    for (const page of HOMES) {
      const measured = await boxes(page);
      expect(measured.email.href, `${page}: the intro e-mail is not the expected mailto link`).toBe(MAILTO);
      expect(measured.footerEmail.href, `${page}: the footer e-mail is not the expected mailto link`).toBe(MAILTO);
      expect(measured.email.width, `${page}: the intro e-mail has no visible box`).toBeGreaterThan(0);
      expect(measured.footerEmail.width, `${page}: the footer e-mail has no visible box`).toBeGreaterThan(0);

      for (const target of targetLinks(measured.intro, 3)) {
        expectAligned(measured.email, target, page, 'intro');
      }
      for (const target of targetLinks(measured.footer, 2)) {
        expectAligned(measured.footerEmail, target, page, 'footer');
      }
    }
  }, 60_000);

  it('opens mailto:julien.petitcolboc@gmail.com when either e-mail link is clicked', async () => {
    for (const page of HOMES) {
      for (const selector of ['.hc-reach a[href^="mailto:"]', '.hc-foot a[href^="mailto:"]']) {
        await navigate(page);
        const requested = cdp!.waitFor(
          'Page.frameRequestedNavigation',
          (params) => String(params.url ?? '').startsWith('mailto:'),
          5_000,
        );
        await cdp!.send('Runtime.evaluate', {
          expression: `document.querySelector(${JSON.stringify(selector)}).click()`,
        });
        expect((await requested).url, `${page} ${selector}: the click does not open the e-mail`).toBe(MAILTO);
      }
    }
  }, 60_000);
});
