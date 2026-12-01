// Nicer rendering of the "Overview of Ruby versions" tool page (tools/ruby), see renderToolMatrix.js. The columns are
// the Ruby branches (3.3, 3.4, ...), with the maintenance phase of every branch in the column headings.
import { renderStatusBadge } from './releaseStatus';
import { parseBranchStacks, renderToolMatrix } from './renderToolMatrix';

export const RUBY_TOOLS_PAGE_PATH = 'tools/ruby';

export const RUBY_BRANCHES_URL = 'https://www.ruby-lang.org/en/downloads/branches/';

const STATUS_LABELS = { current: 'Preview', active: 'Normal', maintenance: 'Legacy', eol: 'EOL' };
const STATUS_TITLES = {
  current: 'Preview release',
  active: 'Normal maintenance: bug fixes and security fixes',
  maintenance: 'Legacy maintenance: security fixes and selected bug fixes',
  eol: 'End of life: no more fixes',
};

const branchOf = (version) => version.split('.').slice(0, 2).join('.');

/**
 * Reads the maintenance phase of every Ruby branch from the ruby-lang.org branches page ("Ruby 3.3 status: legacy
 * maintenance release date: ...").
 * @param {string} branchesPageHtml
 * @returns {Record<string, import('./releaseStatus').ReleaseStatus>} by branch ("3.3"); unknown phases are left out
 */
export const parseRubyReleaseStatuses = (branchesPageHtml) => {
  const text = branchesPageHtml
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ');
  const statuses = {};
  [...text.matchAll(/Ruby (\d+(?:\.\d+)+) status: ([a-z ]+?) release date/g)].forEach(([, version, phase]) => {
    const branch = branchOf(version);
    if (phase === 'normal maintenance') statuses[branch] = 'active';
    else if (phase === 'legacy maintenance' || phase === 'security maintenance') statuses[branch] = 'maintenance';
    else if (phase === 'eol') statuses[branch] = 'eol';
    else if (phase === 'preview') statuses[branch] = 'current';
  });
  return statuses;
};

export const parseRubyStacks = parseBranchStacks;

/**
 * @param {string} tableHtml - the generated table of tools/ruby
 * @param {Record<string, string> | null} [statuses] - the maintenance phase by branch, for the status badges
 * @returns {string | null} the tables to replace it with, or null when it is not in the expected shape
 */
export const renderRubyToolsTables = (tableHtml, statuses = null) =>
  renderToolMatrix(
    parseRubyStacks(tableHtml).map(({ id, defaultBranch, versions }) => ({
      id,
      defaultMajor: defaultBranch,
      cells: Object.fromEntries(Object.entries(versions).map(([branch, label]) => [branch, { label }])),
    })),
    {
      legendHtml:
        'Columns are Ruby branches, <span class="tool-legend-default">highlighted</span> is the default version',
      headerHtmlOf: (branch) =>
        `${branch}${renderStatusBadge(statuses && statuses[branch], STATUS_TITLES, STATUS_LABELS)}`,
    },
  );
