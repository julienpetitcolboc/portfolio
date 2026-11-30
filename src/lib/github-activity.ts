import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface GithubRepo {
  name: string;
  description: string;
  language: string | null;
  updatedAt: string;
  url: string;
}

export interface GithubTotals {
  commits: number;
  activeDays: number;
  projects: number;
}

export interface GithubLanguage {
  name: string;
  share: number;
  /** Exact percentage, used for the segment widths. */
  percent: number;
  /** The exact share is below 1 %: the section prints "<1 %" instead of a rounded 0 or 1. */
  underOne: boolean;
}

export interface GithubActivity {
  updatedAt: string | null;
  repos: GithubRepo[];
  totals: GithubTotals | null;
  languages: GithubLanguage[];
  /** Valid #rrggbb colours keyed by language; invalid or missing entries are ignored. */
  colors: Record<string, string>;
}

const EMPTY: GithubActivity = { updatedAt: null, repos: [], totals: null, languages: [], colors: {} };

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const readRepo = (value: unknown): GithubRepo[] => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const repo = value as Record<string, unknown>;
  const name = typeof repo.name === 'string' ? repo.name.trim() : '';
  const url = typeof repo.url === 'string' ? repo.url.trim() : '';
  const updatedAt = typeof repo.updatedAt === 'string' ? repo.updatedAt.trim() : '';
  if (!name || !/^https?:\/\//i.test(url) || !updatedAt || Number.isNaN(Date.parse(updatedAt))) return [];
  return [
    {
      name,
      description: typeof repo.description === 'string' ? repo.description.trim() : '',
      language: typeof repo.language === 'string' && repo.language.trim() ? repo.language.trim() : null,
      updatedAt,
      url,
    },
  ];
};

const readTotals = (value: unknown): GithubTotals | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const totals = value as Record<string, unknown>;
  if (!isCount(totals.commits) || !isCount(totals.activeDays) || !isCount(totals.projects)) return null;
  return { commits: totals.commits, activeDays: totals.activeDays, projects: totals.projects };
};

const readColors = (value: unknown): Record<string, string> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const colors: Record<string, string> = {};
  for (const [name, color] of Object.entries(value as Record<string, unknown>)) {
    if (typeof name !== 'string' || !name.trim() || typeof color !== 'string') continue;
    const hex = color.trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(hex)) colors[name.trim()] = hex;
  }
  return colors;
};

const readLanguages = (value: unknown): GithubLanguage[] => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const entries = Object.entries(value as Record<string, unknown>).filter(
    (entry): entry is [string, number] =>
      typeof entry[0] === 'string' && entry[0].trim().length > 0 && isCount(entry[1]) && entry[1] > 0,
  );
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  if (!(total > 0)) return [];
  return entries
    .map(([name, count]) => ({
      name: name.trim(),
      count,
      share: Math.round((count / total) * 100),
      percent: (count / total) * 100,
      underOne: count / total < 0.01,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .map(({ name, share, percent, underOne }) => ({ name, share, percent, underOne }));
};

/** Reads src/data/github-stats.json at build time; a missing or broken file yields an empty section. */
export const loadGithubActivity = (): GithubActivity => {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(join(process.cwd(), 'src', 'data', 'github-stats.json'), 'utf8'));
  } catch {
    return EMPTY;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return EMPTY;
  const data = raw as Record<string, unknown>;
  const updatedAt =
    typeof data.updatedAt === 'string' && data.updatedAt.trim() && !Number.isNaN(Date.parse(data.updatedAt))
      ? data.updatedAt.trim()
      : null;
  const repos = Array.isArray(data.repos) ? data.repos.flatMap(readRepo) : [];
  return {
    updatedAt,
    repos: repos.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    totals: readTotals(data.totals),
    languages: readLanguages(data.languages),
    colors: readColors(data.languageColors),
  };
};
