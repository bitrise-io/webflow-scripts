// Nicer rendering of the "Overview of Node.js versions" tool page (tools/node.js). The page is served as the generated
// table of stack ID / default / installed versions + aliases; the browser script swaps that table for one table per
// platform (Xcode, Linux), see renderToolMatrix.js, with the release phase of every version in the column headings.
import { renderStatusBadge } from './releaseStatus';
import { parseGeneratedTable, renderToolMatrix } from './renderToolMatrix';

export const NODE_TOOLS_PAGE_PATH = 'tools/node.js';

/**
 * Reads the stacks out of the generated table.
 * @param {string} contentHtml
 * @returns {{ id: string, defaultMajor: string, versions: Record<string, string> }[]} `versions` maps the major
 *   version to the installed full version (or to the major when only the alias is listed)
 */
export const parseNodeStacks = (contentHtml) =>
  parseGeneratedTable(contentHtml)
    .map(({ id, defaultText, items }) => {
      const versions = {};
      items
        .filter((item) => /^\d+$/.test(item))
        .forEach((major) => {
          versions[major] = major;
        });
      items
        .filter((item) => /^\d+\.\d+\.\d+$/.test(item))
        .forEach((full) => {
          versions[full.split('.')[0]] = full;
        });
      return { id, defaultMajor: defaultText.split('.')[0], versions };
    })
    .filter((stack) => Object.keys(stack.versions).length > 0);

export const NODE_RELEASES_URL = 'https://nodejs.org/en/about/previous-releases';
const STATUS_TITLES = {
  current: 'Current release',
  active: 'Active LTS',
  maintenance: 'Maintenance LTS',
  eol: 'End of life',
};

/**
 * Reads the release phase of every Node.js major version from the nodejs.org "previous releases" page. The page embeds
 * its release data (`status`, `isMaintenance`, `major`) in the Next.js payload the table is rendered from.
 * @param {string} releasesPageHtml
 * @returns {Record<string, 'current' | 'active' | 'maintenance' | 'eol'>} by major version; unknown phases (Alpha) are left out
 */
export const parseNodeReleaseStatuses = (releasesPageHtml) => {
  const statuses = {};
  const pattern = /\\?"status\\?":\\?"(\w+)\\?",\\?"isMaintenance\\?":(true|false),\\?"major\\?":(\d+)/g;
  [...releasesPageHtml.matchAll(pattern)].forEach(([, status, isMaintenance, major]) => {
    if (status === 'EOL') statuses[major] = 'eol';
    else if (status === 'Current') statuses[major] = 'current';
    else if (status === 'LTS') statuses[major] = isMaintenance === 'true' ? 'maintenance' : 'active';
  });
  return statuses;
};

/**
 * @param {string} tableHtml - the generated table of tools/node.js
 * @param {Record<string, string> | null} [statuses] - the release phase by major version, for the status badges
 * @returns {string | null} the tables to replace it with, or null when it is not in the expected shape
 */
export const renderNodeToolsTables = (tableHtml, statuses = null) =>
  renderToolMatrix(
    parseNodeStacks(tableHtml).map(({ id, defaultMajor, versions }) => ({
      id,
      defaultMajor,
      cells: Object.fromEntries(Object.entries(versions).map(([major, label]) => [major, { label }])),
    })),
    {
      legendHtml:
        'Columns are Node.js major versions, <span class="tool-legend-default">highlighted</span> is the default version',
      headerHtmlOf: (major) => `${major}${renderStatusBadge(statuses && statuses[major], STATUS_TITLES)}`,
    },
  );
