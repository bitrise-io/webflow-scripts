// Nicer rendering of the "Overview of Go versions" tool page (tools/go), see renderToolMatrix.js. The columns are the
// Go releases (1.26, 1.27, ...). Go supports the two latest major releases, every older one is end of life.
import { renderStatusBadge } from './releaseStatus';
import { parseBranchStacks, renderToolMatrix } from './renderToolMatrix';

export const GO_TOOLS_PAGE_PATH = 'tools/go';

export const GO_RELEASES_URL = 'https://go.dev/doc/devel/release';

// Each major Go release is supported until there are two newer major releases.
const SUPPORTED_RELEASES = 2;

const STATUS_LABELS = { active: 'Supported' };
const STATUS_TITLES = {
  active: 'Supported: one of the two latest Go releases',
  eol: 'End of life: there are two newer Go releases',
};

/**
 * Reads the release phase of the Go releases from the go.dev release history: the two latest major releases are
 * supported, everything older is end of life.
 * @param {string} releaseHistoryHtml
 * @returns {Record<string, import('./releaseStatus').ReleaseStatus>} by release ("1.27")
 */
export const parseGoReleaseStatuses = (releaseHistoryHtml) => {
  const releases = [
    ...new Set([...releaseHistoryHtml.matchAll(/id="go(\d+\.\d+)(?:\.0)?"/g)].map((match) => match[1])),
  ].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  return Object.fromEntries(releases.map((release, index) => [release, index < SUPPORTED_RELEASES ? 'active' : 'eol']));
};

/**
 * @param {string} tableHtml - the generated table of tools/go
 * @param {Record<string, string> | null} [statuses] - the phase by release, for the status badges
 * @returns {string | null} the tables to replace it with, or null when it is not in the expected shape
 */
export const renderGoToolsTables = (tableHtml, statuses = null) =>
  renderToolMatrix(
    parseBranchStacks(tableHtml).map(({ id, defaultBranch, versions }) => ({
      id,
      defaultMajor: defaultBranch,
      cells: Object.fromEntries(Object.entries(versions).map(([release, label]) => [release, { label }])),
    })),
    {
      legendHtml:
        'Columns are Go releases, <span class="tool-legend-default">highlighted</span> is the default version',
      headerHtmlOf: (release) =>
        `${release}${renderStatusBadge(statuses && statuses[release], STATUS_TITLES, STATUS_LABELS)}`,
    },
  );
