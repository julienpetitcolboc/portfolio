import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';
import { createWorld, countLive, stepWorld } from '../scripts/board/life';
import { strings } from '../i18n';
import { resumeTitle } from './meta';
import { ogImages } from './og-paths';
import { getResume } from './resume';

const WIDTH = 1200;
const HEIGHT = 630;
/** The board band under the text: 120 × 25 cells of 10 px. */
const CELL = 10;
const COLS = WIDTH / CELL;
const ROWS = 25;
const BOARD_TOP = HEIGHT - ROWS * CELL;
const LIFE = ['#ff8a00', '#f0306a', '#9a2fe0', '#3c56ff'];
const PAPER = '#e8e5dc';
const INK = '#1b1a17';
const MUTE = '#6a665f';
const ACCENT = '#2433ff';

const hash = (text: string): number => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

const random = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** A deterministic Game of Life band: the same page text always gives the same cells. */
const board = (seedText: string): string => {
  const world = createWorld(COLS, ROWS);
  const rnd = random(hash(seedText));
  for (let i = 0; i < world.cells.length; i++) if (rnd() < 0.18) world.cells[i] = 1;
  for (let generation = 0; generation < 12; generation++) stepWorld(world);
  if (countLive(world.cells) < 40) {
    for (let i = 0; i < world.cells.length; i += 7) world.cells[i] = 1;
    for (let generation = 0; generation < 6; generation++) stepWorld(world);
  }
  let cells = '';
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const at = y * world.w + x;
      if (!world.cells[at]) continue;
      const colour = LIFE[world.age[at]! % LIFE.length]!;
      cells += `<rect x="${x * CELL}" y="${BOARD_TOP + y * CELL}" width="${CELL}" height="${CELL}" fill="${colour}"/>`;
    }
  }
  let lines = '';
  for (let x = 0; x <= COLS; x++) lines += `<path d="M${x * CELL} ${BOARD_TOP}V${HEIGHT}" stroke="#d8d4c8"/>`;
  for (let y = 0; y <= ROWS; y++) lines += `<path d="M0 ${BOARD_TOP + y * CELL}H${WIDTH}" stroke="#d8d4c8"/>`;
  return `${lines}${cells}`;
};

type ImageText = { name: string; headline: string; label: string; title: string; preview: string };

const textCard = (text: ImageText) => ({
  type: 'div',
  props: {
    style: {
      width: '100%',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      padding: '54px 64px 280px',
      fontFamily: 'Geist Pixel',
      color: INK,
    },
    children: [
      {
        type: 'div',
        props: { style: { display: 'flex', fontSize: 22, letterSpacing: '0.08em', color: ACCENT }, children: text.label },
      },
      {
        type: 'div',
        props: { style: { display: 'flex', marginTop: 24, fontSize: 72, lineHeight: 1.02, letterSpacing: '-0.02em' }, children: text.name },
      },
      {
        type: 'div',
        props: { style: { display: 'flex', marginTop: 20, fontSize: 30, lineHeight: 1.35, color: MUTE }, children: text.headline },
      },
      {
        type: 'div',
        props: { style: { display: 'flex', marginTop: 14, fontSize: 24, color: ACCENT }, children: text.preview },
      },
    ],
  },
});

const render = async (text: ImageText, font: ArrayBuffer): Promise<Buffer> => {
  const svg = await satori(textCard(text) as unknown as Parameters<typeof satori>[0], {
    width: WIDTH,
    height: HEIGHT,
    fonts: [{ name: 'Geist Pixel', data: font, weight: 400, style: 'normal' }],
  });
  const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const composed =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">` +
    `<rect width="${WIDTH}" height="${HEIGHT}" fill="${PAPER}"/>` +
    board(`${text.title}\n${text.name}\n${text.headline}\n${text.label}`) +
    `<rect x="0" y="0" width="${WIDTH}" height="${BOARD_TOP}" fill="${PAPER}"/>` +
    `<rect x="0" y="${BOARD_TOP - 2}" width="${WIDTH}" height="2" fill="${INK}"/>` +
    inner +
    '</svg>';
  return new Resvg(composed, { font: { loadSystemFonts: false } }).render().asPng();
};

/** Builds the three preview images into dist/og; called once, after the static build. */
export const generateOgImages = async (distDir: string): Promise<void> => {
  const fontData = readFileSync(join(process.cwd(), 'src/assets/fonts/GeistPixel-Square.woff'));
  const font = fontData.buffer.slice(fontData.byteOffset, fontData.byteOffset + fontData.byteLength) as ArrayBuffer;
  const fr = getResume('fr');
  const en = getResume('en');
  const tf = strings('fr');
  const te = strings('en');
  const images: { path: string; text: ImageText }[] = [
    {
      path: ogImages.homeFr,
      text: { name: fr.name, headline: fr.headline, label: 'PORTFOLIO', title: resumeTitle(fr, tf.board.title(fr.name)), preview: tf.sharePreview },
    },
    {
      path: ogImages.homeEn,
      text: { name: en.name, headline: en.headline, label: 'PORTFOLIO', title: resumeTitle(en, te.board.title(en.name)), preview: te.sharePreview },
    },
    {
      path: ogImages.cvFr,
      text: { name: fr.name, headline: fr.headline, label: 'CV', title: `CV — ${fr.name}`, preview: '' },
    },
  ];
  mkdirSync(join(distDir, 'og'), { recursive: true });
  for (const image of images) {
    const png = await render(image.text, font);
    writeFileSync(join(distDir, image.path.replace(/^\//, '')), png);
  }
};
