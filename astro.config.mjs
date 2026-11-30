import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { legacyRedirects } from './src/data/redirects.ts';
import { site } from './src/data/site.ts';
import { umamiScript, umamiWebsiteId } from './src/lib/analytics.ts';
import { generateOgImages } from './src/lib/og.ts';

// old pages and project pages: Astro writes a minimal redirect page with no layout,
// so the audience tracker is added here, after the build, like on every other page
const redirectTracker = () => ({
  name: 'redirect-tracker',
  hooks: {
    'astro:build:done': async ({ dir, logger }) => {
      const tag = `<script src="${umamiScript}" data-website-id="${umamiWebsiteId}" async></script>`;
      for (const { path } of legacyRedirects) {
        const file = join(fileURLToPath(dir), path.replace(/^\//, ''), 'index.html');
        try {
          const html = await readFile(file, 'utf8');
          if (!html.includes(umamiScript)) await writeFile(file, html.replace(/<body\b[^>]*>/, (body) => `${tag}${body}`));
        } catch (error) {
          logger.warn(`no redirect page for ${path}: ${error instanceof Error ? error.message : error}`);
        }
      }
    },
  },
});

// each home and the French CV get their own 1200 × 630 preview, generated after the pages are written
const ogImages = () => ({
  name: 'og-images',
  hooks: {
    'astro:build:done': async ({ dir, logger }) => {
      await generateOgImages(fileURLToPath(dir));
      logger.info('preview images written to /og');
    },
  },
});

const redirects = Object.fromEntries(legacyRedirects.map((redirect) => [redirect.path, redirect.target]));
const exclusionPath = '/a7f3k9q2m6x1/';

export default defineConfig({
  site: site.url,
  output: 'static',
  compressHTML: true,
  build: { inlineStylesheets: 'auto' },
  redirects,
  integrations: [
    sitemap({
      filter: (page) => new URL(page).pathname !== exclusionPath,
      i18n: {
        defaultLocale: 'fr',
        locales: {
          fr: 'fr',
          en: 'en',
        },
      },
    }),
    redirectTracker(),
    ogImages(),
  ],
});
