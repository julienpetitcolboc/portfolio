import { getResume } from '../lib/resume';

/** Pages that no longer exist. Each one is built as a real page so it carries the tracker too. */
export interface LegacyRedirect {
  path: string;
  target: string;
}

export const legacyRedirects: LegacyRedirect[] = [
  { path: '/labo/', target: '/' },
  { path: '/histoire/', target: '/' },
  { path: '/en/lab/', target: '/en/' },
  { path: '/en/story/', target: '/en/' },
  ...getResume('fr').projects.map((project) => ({ path: `/projets/${project.slug}/`, target: '/#hc-projects' })),
  ...getResume('en').projects.map((project) => ({ path: `/en/projects/${project.slug}/`, target: '/en/#hc-projects' })),
];
