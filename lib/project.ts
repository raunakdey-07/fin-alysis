/** Where the source lives. One place, so no link on the page can go stale alone. */
export const REPO_URL = 'https://github.com/raunakdey-07/fin-alysis';
export const REPO_LINKS = {
  scoring: `${REPO_URL}/blob/main/lib/metrics/index.ts`,
  issues: `${REPO_URL}/issues`,
  contributing: `${REPO_URL}/blob/main/CONTRIBUTING.md`,
  license: `${REPO_URL}/blob/main/LICENSE`,
} as const;
