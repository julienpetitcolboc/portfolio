// Acceptance tests for issue #36: remove drawing sharing completely.
//
// Contract the tests pin:
//   - FR/EN homes and CV pages have no [data-share-drawing], no [data-share-status], no share button,
//     no share text and no share CSS.
//   - src/scripts/board/index.ts no longer reads #d=, imports share/share-button or builds a shared
//     grid; it always takes the normal path (name note, soup, opening) except reduced motion.
//   - src/ has no reference to shareUrl, initShareButton, initialWorldFromUrl, sharePreview,
//     shareLabel, shareCopied, share-button, share.ts, share-drawing, share-status or #d=; the two
//     share modules are gone.
//   - the FR/EN home previews no longer use the drawing phrase, stay 1200 × 630 PNGs; the French CV
//     preview keeps its /og/cv-fr.png card.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const OUT = join(ROOT, 'node_modules', '.cache', 'acceptance-36-dist');
const GUARDS = join(ROOT, 'node_modules', '.cache', 'acceptance-36-guards');

type Page = { url: string; html: string };

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

const sourceFiles = () => walk(join(ROOT, 'src')).filter((file) => /\.(ts|astro|css|json|md|svg)$/.test(file));

const sources = () => new Map(sourceFiles().map((file) => [relative(ROOT, file), readFileSync(file, 'utf8')]));

const meta = (html: string, key: 'property' | 'name', value: string) =>
  html.match(new RegExp(`<meta\\s+${key}=["']${value}["'][^>]*content=["']([^"']*)["']`, 'i'))?.[1] ?? null;

const pngSize = (path: string) => {
  const png = readFileSync(join(OUT, path));
  expect(png.subarray(1, 4).toString('latin1'), `${path} is not a PNG`).toBe('PNG');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

let pages: Page[] = [];
let css = '';

beforeAll(() => {
  rmSync(OUT, { recursive: true, force: true });
  execFileSync('npx', ['astro', 'build', '--outDir', OUT], { cwd: ROOT, stdio: 'pipe' });
  pages = walk(OUT)
    .filter((file) => file.endsWith('.html'))
    .map((file) => ({
      url: '/' + relative(OUT, file).replace(/index\.html$/, '').replace(/\.html$/, ''),
      html: readFileSync(file, 'utf8'),
    }));
  css = walk(OUT)
    .filter((file) => file.endsWith('.css'))
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n');
}, 180_000);

afterAll(() => {
  rmSync(OUT, { recursive: true, force: true });
  rmSync(GUARDS, { recursive: true, force: true });
});

const pageAt = (url: string) => {
  const page = pages.find((candidate) => candidate.url === url);
  expect(page, `${url} not built`).toBeDefined();
  return page!;
};

const home = (url: '/' | '/en/') => pageAt(url);
const cv = () => pageAt('/cv/');

const SHARE_TEXT = /Partager le dessin|Share the drawing|Lien copié|Link copied|data-share-drawing|data-share-status|share-drawing|share-status/;
const FORBIDDEN = [
  'shareUrl',
  'initShareButton',
  'initialWorldFromUrl',
  'sharePreview',
  'shareLabel',
  'shareCopied',
  'share-button',
  'share.ts',
  'share-drawing',
  'share-status',
  '#d=',
];

describe('#36 the homes and CV pages no longer show a share control', () => {
  it('has no share markup, label, confirmation or share CSS', () => {
    for (const url of ['/', '/en/'] as const) {
      const page = home(url);
      expect(page.html, `${url} still has share markup`).not.toMatch(SHARE_TEXT);
      expect(page.html, `${url} lost the rest of the HUD`).toMatch(/class="hud tr"/);
    }
    for (const url of ['/cv/', '/en/cv/']) {
      expect(pageAt(url).html, `${url} still has share markup`).not.toMatch(SHARE_TEXT);
    }
    expect(css, 'the share CSS is still shipped').not.toMatch(/\.share-drawing|\.share-status/);
  });
});

describe('#36 a #d= URL starts the normal board', () => {
  it('has no hash/share path and keeps the normal name, soup and opening', () => {
    const board = read('src/scripts/board/index.ts');
    expect(board, 'the board still reads the drawing hash').not.toMatch(/initialWorldFromUrl|sharedGrid|pendingShared|#d=|location\.hash/);
    expect(board, 'the board still initialises the share button').not.toMatch(/initShareButton|share-button/);
    expect(board, 'the board still branches on a shared world').not.toMatch(/reduced\s*\|\|\s*shared/);
    expect(board, 'the normal entry is no longer reduced ? direct : intro').toMatch(/reduced\s*\?\s*'direct'\s*:\s*'intro'/);
    expect(board, 'the opening is gone').toContain('startIntro');
    expect(board, 'the soup is gone').toContain('seedWorld');
    expect(board, 'the name note is still hidden for a shared grid').not.toMatch(/note\.hidden\s*=/);
  });
});

describe('#36 no drawing-share reference or module remains in src', () => {
  it('has none of the share symbols and has removed the two share modules', () => {
    for (const [file, text] of sources()) {
      for (const token of FORBIDDEN) {
        expect(text, `${file} still contains ${token}`).not.toContain(token);
      }
    }
    expect(existsSync(join(ROOT, 'src/scripts/board/share.ts')), 'share.ts is still in src').toBe(false);
    expect(existsSync(join(ROOT, 'src/scripts/board/share-button.ts')), 'share-button.ts is still in src').toBe(false);
  });
});

describe('#36 the home previews drop the drawing phrase and the CV preview stays', () => {
  it('has no preview field and keeps 1200 × 630 home and CV previews', () => {
    const og = read('src/lib/og.ts');
    expect(og, 'og.ts still has a preview field').not.toMatch(/\bpreview\s*:|\btext\.preview\b/);
    expect(og, 'og.ts still uses sharePreview').not.toMatch(/sharePreview/);
    expect(og, 'the CV preview changed').toMatch(/path: ogImages\.cvFr/);
    expect(og, 'the CV preview changed').toMatch(/label: 'CV'/);
    expect(og, 'the CV preview changed').toMatch(/CV —/);

    for (const url of ['/', '/en/'] as const) {
      const page = home(url);
      const image = meta(page.html, 'property', 'og:image');
      const twitter = meta(page.html, 'name', 'twitter:image');
      expect(image, `${url}: no og:image`).not.toBeNull();
      expect(twitter, `${url}: no twitter:image`).toBe(image);
      expect(image, `${url}: not an absolute PNG`).toMatch(/^https:\/\/sliiz\.com\/[^?#\s]+\.png$/);
      expect(pngSize(new URL(image!).pathname), `${url}: preview size`).toEqual([1200, 630]);
    }

    const cvPage = cv();
    const cvImage = meta(cvPage.html, 'property', 'og:image');
    expect(cvImage, 'the CV lost its preview').toBe('https://sliiz.com/og/cv-fr.png');
    expect(pngSize(new URL(cvImage!).pathname), 'CV preview size').toEqual([1200, 630]);
  });
});

describe('#36 guards accepts deleting the retired tests and refuses other locked-test changes', () => {
  it('allows the retired test removals and still refuses every other test change', () => {
    const workflow = read('.github/workflows/guards.yml').split('\n');
    const diffLine = workflow.findIndex((line) => line.includes('--diff-filter=MDRT'));
    expect(diffLine, 'guards has no locked-tests diff').toBeGreaterThanOrEqual(0);
    let runLine = diffLine;
    while (runLine >= 0 && !workflow[runLine]!.trim().startsWith('run: |')) runLine--;
    expect(runLine, 'guards has no locked-tests run block').toBeGreaterThanOrEqual(0);
    const indent = (workflow[runLine + 1]!.match(/^\s*/)?.[0] ?? '').length;
    const block: string[] = [];
    for (let index = runLine + 1; index < workflow.length; index++) {
      const line = workflow[index]!;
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
    write('tests/acceptance/18/old.test.ts', '18\n');
    write('tests/acceptance/19/old.test.ts', '19\n');
    write('tests/acceptance/30/locked.test.ts', '30\n');
    write('tests/share.test.ts', 'share\n');
    write('tests/fit-cell.test.ts', 'fit\n');
    write('tests/unit/plain.test.ts', 'unit\n');
    write('src/app.ts', 'app\n');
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

    expect(run('delete-18-19', () => {
      rmSync(join(GUARDS, 'tests/acceptance/18'), { recursive: true });
      rmSync(join(GUARDS, 'tests/acceptance/19'), { recursive: true });
    }), 'deleting tests/acceptance/18 and 19 must be allowed').toBe(0);

    expect(run('delete-share', () => {
      rmSync(join(GUARDS, 'tests/share.test.ts'));
    }), 'deleting tests/share.test.ts must be allowed').toBe(0);

    expect(run('delete-fit-cell', () => {
      rmSync(join(GUARDS, 'tests/fit-cell.test.ts'));
    }), 'deleting tests/fit-cell.test.ts must be allowed').toBe(0);

    expect(run('delete-share-fit-cell', () => {
      rmSync(join(GUARDS, 'tests/share.test.ts'));
      rmSync(join(GUARDS, 'tests/fit-cell.test.ts'));
    }), 'deleting tests/share.test.ts and tests/fit-cell.test.ts together must be allowed').toBe(0);

    expect(run('modify-30', () => write('tests/acceptance/30/locked.test.ts', 'changed\n'))).not.toBe(0);
    expect(run('rename-18', () => git(['mv', 'tests/acceptance/18/old.test.ts', 'tests/acceptance/18/renamed.test.ts']))).not.toBe(0);
    expect(run('delete-30', () => rmSync(join(GUARDS, 'tests/acceptance/30/locked.test.ts')))).not.toBe(0);
    expect(run('modify-18', () => write('tests/acceptance/18/old.test.ts', 'changed\n'))).not.toBe(0);
    expect(run('modify-share', () => write('tests/share.test.ts', 'changed\n')), 'modifying tests/share.test.ts must be refused').not.toBe(0);
    expect(run('delete-fit-cell-modify-30', () => {
      rmSync(join(GUARDS, 'tests/fit-cell.test.ts'));
      write('tests/acceptance/30/locked.test.ts', 'changed\n');
    }), 'deleting tests/fit-cell.test.ts with a locked acceptance test change must be refused').not.toBe(0);
    expect(run('delete-18-modify-30', () => {
      rmSync(join(GUARDS, 'tests/acceptance/18'), { recursive: true });
      write('tests/acceptance/30/locked.test.ts', 'changed\n');
    })).not.toBe(0);
  });
});
