// The release phase badges (Current, LTS, EOL) in the column headings of the tool overviews, and the script tag that
// carries the phases from the worker, which looks them up, to the browser script.

export const STATUS_SCRIPT_ID = 'release-status';

/** @typedef {'current' | 'active' | 'maintenance' | 'eol'} ReleaseStatus */

// Supported (LTS) versions are green while Active (or in premier support) and yellow in Maintenance (extended support).
const LABELS = { current: 'Current', active: 'LTS', maintenance: 'LTS', eol: 'EOL' };

/**
 * @param {string | undefined} status
 * @param {Record<ReleaseStatus, string>} titles - the hover text of each phase
 * @param {Partial<Record<ReleaseStatus, string>>} [labels] - the text of the badges, where it differs from the default
 * @returns {string} the badge, or nothing when the phase is not known
 */
export const renderStatusBadge = (status, titles, labels = {}) => {
  const label = labels[status] || LABELS[status];
  return label ? `<span class="release-status is-${status}" title="${titles[status]}">${label}</span>` : '';
};

/**
 * @param {Record<string, string>} statuses - the phase by major version
 * @returns {string} the script tag
 */
export const renderStatusScript = (statuses) =>
  `<script type="application/json" id="${STATUS_SCRIPT_ID}">${JSON.stringify(statuses).replaceAll('<', '\\u003c')}</script>`;

/**
 * @param {Document} [root]
 * @returns {Record<string, string> | null} the release phases embedded by the worker, if any
 */
export const readStatusScript = (root = document) => {
  try {
    return JSON.parse(root.getElementById(STATUS_SCRIPT_ID).textContent);
  } catch (error) {
    return null;
  }
};
