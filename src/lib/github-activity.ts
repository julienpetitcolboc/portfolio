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
}

export interface GithubActivity {
  repos: GithubRepo[];
  totals: GithubTotals | null;
  languages: GithubLanguage[];
}

const EMPTY: GithubActivity = { repos: [], totals: null, languages: [] };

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

const readLanguages = (value: unknown): GithubLanguage[] => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const entries = Object.entries(value as Record<string, unknown>).filter(
    (entry): entry is [string, number] =>
      typeof entry[0] === 'string' && entry[0].trim().length > 0 && isCount(entry[1]) && entry[1] > 0,
  );
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  if (!(total > 0)) return [];
  return entries
    .map(([name, count]) => ({ name: name.trim(), count, share: Math.round((count / total) * 100) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .map(({ name, share }) => ({ name, share }));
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
  return {
    repos: Array.isArray(data.repos) ? data.repos.flatMap(readRepo) : [],
    totals: readTotals(data.totals),
    languages: readLanguages(data.languages),
  };
};
