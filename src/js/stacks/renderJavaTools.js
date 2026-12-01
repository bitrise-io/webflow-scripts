// Nicer rendering of the "Overview of Java versions" tool page (tools/java), see renderToolMatrix.js. Java specifics:
// - the default can carry a note ("17 (set by /Users/vagrant/.jenv/version)"), shown in a popover on the default cell
// - macOS stacks list every JDK twice in jenv: by its plain version (17.0.21) and by its Eclipse Temurin name
//   (`temurin64-17.0.21`). The Temurin names are not columns of their own, the Xcode table has a Standard / Temurin
//   switch instead. The default is only marked in the Temurin view when a Temurin name is the default.
// - Linux stacks list `java-17-openjdk` style names, without a full version
import { renderStatusBadge } from './releaseStatus';
import { parseGeneratedTable, renderToolMatrix } from './renderToolMatrix';

export const JAVA_TOOLS_PAGE_PATH = 'tools/java';

export const ADOPTIUM_SUPPORT_URL = 'https://adoptium.net/en-GB/support';
export const ORACLE_ROADMAP_URL = 'https://www.oracle.com/java/technologies/java-se-support-roadmap.html';

const STATUS_TITLES = {
  current: 'Current release (not LTS)',
  active: 'LTS, in Oracle Premier Support',
  maintenance: 'LTS, in Oracle Extended Support',
  eol: 'End of availability of Eclipse Temurin',
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * The last moment of the month named in "At least Sep 2033", "March 2022" or "September 2026****".
 * @param {string} text
 * @returns {Date | null}
 */
const endOfMonth = (text) => {
  const match = text.match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/);
  const month = match ? MONTHS.indexOf(match[1].toLowerCase()) : -1;
  return month < 0 ? null : new Date(Date.UTC(Number(match[2]), month + 1, 1) - 1);
};

const tableRows = (html) =>
  [...html.matchAll(/<tr[\s\S]*?<\/tr>/g)].map(([row]) =>
    [...row.matchAll(/<t[dh][\s\S]*?<\/t[dh]>/g)].map(([cell]) =>
      cell
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    ),
  );

/**
 * The release phase of the Java major versions. Adoptium maintains the Temurin builds the stacks install, so its support
 * table decides what is supported (LTS) and what has reached its end of availability (EOL), and shows the releases that
 * are not LTS yet. The Oracle support roadmap tells whether an LTS version is still in premier support (green) or in
 * extended support (yellow).
 * @param {string} adoptiumHtml - https://adoptium.net/en-GB/support
 * @param {string | null} oracleHtml - https://www.oracle.com/java/technologies/java-se-support-roadmap.html
 * @param {Date} [now]
 * @returns {Record<string, import('./releaseStatus').ReleaseStatus>} by major version
 */
export const parseJavaReleaseStatuses = (adoptiumHtml, oracleHtml, now = new Date()) => {
  const premierUntil = {};
  tableRows(oracleHtml || '').forEach(([release, , premier]) => {
    const match = release && release.match(/^(\d+) \(LTS\)/);
    if (match && premier) premierUntil[match[1]] = endOfMonth(premier);
  });

  const statuses = {};
  tableRows(adoptiumHtml).forEach(([version, , , nextRelease, endOfAvailability]) => {
    const match = version && version.match(/^Java (\d+)( \(LTS\))?/);
    const end = endOfAvailability && endOfMonth(endOfAvailability);
    if (!match || !end) return;
    const [, major, lts] = match;
    if (end < now || /EOSL/.test(nextRelease)) statuses[major] = 'eol';
    else if (!lts) statuses[major] = 'current';
    else statuses[major] = premierUntil[major] && premierUntil[major] < now ? 'maintenance' : 'active';
  });
  return statuses;
};

const DOTTED_VERSION = /^\d+(\.\d+)+$/;
const segmentCount = (version) => version.split('.').length;

/**
 * Splits "17", "17 (set by /path)", "java-17-openjdk" or "temurin64-17.0.21" into the major version and the note.
 * @param {string} text
 * @returns {{ major: string, note: string | null } | null}
 */
export const parseJavaDefault = (text) => {
  const match = text.trim().match(/^(?:java-|temurin64-)?(\d+)(?:\.[\d.]+)?(?:-openjdk)?\s*(?:\((.*)\))?$/);
  return match ? { major: match[1], note: match[2] ? match[2].trim() : null } : null;
};

/**
 * Reads the stacks out of the generated table.
 * @param {string} contentHtml
 * @returns {{
 *  id: string;
 *  defaultMajor: string | null;
 *  defaultNote: string | null;
 *  defaultIsTemurin: boolean;
 *  versions: Record<string, string>;
 *  temurin: Record<string, string>;
 * }[]} `versions` maps the major to the most specific installed version, `temurin` the major to its Temurin build
 */
export const parseJavaStacks = (contentHtml) =>
  parseGeneratedTable(contentHtml)
    .map(({ id, defaultText, items }) => {
      const versions = {};
      const temurin = {};
      const seen = (major, version) => {
        if (!versions[major] || segmentCount(version) > segmentCount(versions[major])) versions[major] = version;
      };
      items.forEach((item) => {
        const temurinMatch = item.match(/^temurin64-(\d+(?:\.\d+)*)$/);
        const javaMatch = item.match(/^java-(\d+)-openjdk$/);
        const defaultItem = parseJavaDefault(item);
        if (temurinMatch) [temurin[temurinMatch[1].split('.')[0]]] = [temurinMatch[1]];
        else if (DOTTED_VERSION.test(item)) seen(item.split('.')[0], item);
        else if (javaMatch) seen(javaMatch[1], javaMatch[1]);
        else if (defaultItem) seen(defaultItem.major, defaultItem.major);
      });
      const parsedDefault = parseJavaDefault(defaultText);
      return {
        id,
        defaultMajor: parsedDefault ? parsedDefault.major : null,
        defaultNote: parsedDefault ? parsedDefault.note : null,
        defaultIsTemurin: /^\s*temurin64-/.test(defaultText),
        versions,
        temurin,
      };
    })
    .filter((stack) => Object.keys(stack.versions).length > 0);

const toCells = (versions, defaultMajor, defaultNote) =>
  Object.fromEntries(
    Object.entries(versions).map(([major, label]) => {
      const cell = { label };
      if (major === defaultMajor && defaultNote) cell.popover = `Default version, ${defaultNote}`;
      return [major, cell];
    }),
  );

/**
 * @param {string} tableHtml - the generated table of tools/java
 * @param {string} temurinLogoUrl - the URL of the Temurin logo image
 * @param {Record<string, string> | null} [statuses] - the release phase by major version, for the status badges
 * @returns {string | null} the tables to replace it with, or null when it is not in the expected shape
 */
export const renderJavaToolsTables = (tableHtml, temurinLogoUrl, statuses = null) =>
  renderToolMatrix(
    parseJavaStacks(tableHtml).map(({ id, defaultMajor, defaultNote, defaultIsTemurin, versions, temurin }) => ({
      id,
      defaultMajor: defaultIsTemurin ? null : defaultMajor,
      cells: toCells(versions, defaultMajor, defaultNote),
      alternatives: {
        temurin: {
          defaultMajor: defaultIsTemurin ? defaultMajor : null,
          cells: toCells(temurin, defaultMajor, defaultIsTemurin ? defaultNote : null),
        },
      },
    })),
    {
      columnWidth: '5.5rem',
      xcodeVariants: [
        { key: 'standard', labelHtml: 'Standard', title: 'The versions by their plain names, for example 17.0.21' },
        {
          key: 'temurin',
          labelHtml: `<img src="${temurinLogoUrl}" alt="" class="tool-variant-logo" />Temurin`,
          title: 'The Eclipse Temurin builds, by their temurin64- names, for example temurin64-17.0.21',
        },
      ],
      legendHtml:
        'Columns are Java major versions, <span class="tool-legend-default">highlighted</span> is the default version',
      headerHtmlOf: (major) => `${major}${renderStatusBadge(statuses && statuses[major], STATUS_TITLES)}`,
    },
  );
