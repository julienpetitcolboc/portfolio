/** The cookieless Umami tracker and the site it measures. */
export const umamiScript = 'https://umami.sliiz.com/script.js';
export const umamiWebsiteId = '4fb0e6cb-47ce-4a62-8332-c9db563c6ce8';

export type AnalyticsEvent = 'cv-download' | 'click-github' | 'click-linkedin' | 'click-email';

/** The named event a link reports, when it is one Umami should count. */
export const analyticsEvent = (href: string | undefined): AnalyticsEvent | undefined => {
  if (!href) return undefined;
  if (/\.pdf(?:[?#].*)?$/i.test(href)) return 'cv-download';
  if (/^https:\/\/(www\.)?github\.com\/[^/?#]+\/?$/i.test(href)) return 'click-github';
  if (/^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(href)) return 'click-linkedin';
  if (/^mailto:/i.test(href)) return 'click-email';
  return undefined;
};

/** Spread onto an anchor: the tracker reads data-umami-event on click. */
export const analyticsAttrs = (href: string | undefined): Record<string, string> => {
  const event = analyticsEvent(href);
  return event ? { 'data-umami-event': event } : {};
};
