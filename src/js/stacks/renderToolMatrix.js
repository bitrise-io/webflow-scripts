// Shared by the nicer renderings of the tool overview pages (tools/node.js, tools/java). Those pages are served as a
// generated table of stack ID / default / installed versions + aliases; the browser script swaps it for one table per
// platform (Xcode, Linux) in the style of the stacks overview, with a column per major version, the installed version in
// each cell and the default highlighted. Pure text; styles live in css/stacks.css.
import { escapeHtml } from '../shared/format';

export const textOf = (html) => html.replace(/<[^>]*>/g, '').trim();

/**
 * Reads the rows of the generated table.
 * @param {string} contentHtml
 * @returns {{ id: string, defaultText: string, items: string[] }[]}
 */
export const parseGeneratedTable = (contentHtml) =>
  [...contentHtml.matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
    .map(([, row]) => [...row.matchAll(/<td>([\s\S]*?)<\/td>/g)].map((match) => match[1]))
    .filter((cells) => cells.length >= 3)
    .map(([idCell, defaultCell, versionsCell]) => ({
      id: textOf(idCell),
      defaultText: textOf(defaultCell),
      items: [...versionsCell.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((match) => textOf(match[1])),
    }))
    .filter((row) => row.id);

/**
 * Reads the stacks of a tool whose columns are the minor versions (Ruby 3.3, Go 1.27), out of the generated table.
 * @param {string} contentHtml
 * @returns {{ id: string, defaultBranch: string | null, versions: Record<string, string> }[]} `versions` maps the
 *   branch ("3.3") to the installed full version ("3.3.7"), or to the branch when only the alias is listed; bare
 *   major aliases ("3") are left out
 */
export const parseBranchStacks = (contentHtml) => {
  const branchOf = (version) => version.split('.').slice(0, 2).join('.');
  return parseGeneratedTable(contentHtml)
    .map(({ id, defaultText, items }) => {
      const versions = {};
      items
        .filter((item) => /^\d+\.\d+$/.test(item))
        .forEach((branch) => {
          versions[branch] = branch;
        });
      items
        .filter((item) => /^\d+\.\d+\.\d+$/.test(item))
        .forEach((full) => {
          versions[branchOf(full)] = full;
        });
      return { id, defaultBranch: /^\d+\.\d+/.test(defaultText) ? branchOf(defaultText) : null, versions };
    })
    .filter((stack) => Object.keys(stack.versions).length > 0);
};

const xcodeSortKey = (id) => {
  const match = id.match(/^osx-xcode-(\d+)\.(\d+)\.x(-edge)?$/);
  if (!match) return [-1, -1, 0];
  return [Number(match[1]), Number(match[2]), match[3] ? 0 : 1]; // the stable stack above its edge twin
};

const compareXcode = (a, b) => {
  const [keyA, keyB] = [xcodeSortKey(a.id), xcodeSortKey(b.id)];
  for (let i = 0; i < keyA.length; i += 1) if (keyA[i] !== keyB[i]) return keyB[i] - keyA[i];
  return a.id.localeCompare(b.id);
};

const compareLinux = (a, b) => b.id.localeCompare(a.id, undefined, { numeric: true });

/**
 * One cell of the matrix.
 * @typedef {{
 *  label: string;
 *  title?: string;
 *  popover?: string;
 * }} ToolCell
 * @typedef {{ defaultMajor: string | null, cells: Record<string, ToolCell> }} ToolStackView
 * One row of the matrix. `alternatives` holds the other views of the row (see `xcodeVariants`).
 * @typedef {ToolStackView & { id: string, alternatives?: Record<string, ToolStackView> }} ToolStack
 * A switch above the Xcode table between views of it.
 * @typedef {{ key: string, labelHtml: string, title?: string }} ToolVariant
 */

const renderCell = (stack, major) => {
  const cell = stack.cells[major];
  if (!cell) return '<div class="tool-cell tool-missing" aria-label="Not installed">–</div>';
  const isDefault = stack.defaultMajor === major;
  const classes = `tool-cell tool-installed${isDefault ? ' is-default' : ''}${cell.popover ? ' has-popover' : ''}`;
  const title = isDefault && !cell.popover ? ' title="Default version"' : '';
  const popover = cell.popover ? `<span class="tool-popover" role="tooltip">${escapeHtml(cell.popover)}</span>` : '';
  const tabindex = cell.popover ? ' tabindex="0"' : '';
  return `<div class="${classes}"${title}${tabindex}><span class="tool-version">${escapeHtml(cell.label)}</span>${popover}</div>`;
};

const renderTable = (stacks, headerHtmlOf, columnWidth) => {
  const majors = [...new Set(stacks.flatMap((stack) => Object.keys(stack.cells)))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
  const columns = `grid-template-columns: minmax(12rem, 1fr) repeat(${majors.length}, ${columnWidth})`;
  const header = `<div class="stack-row stack-row-header tool-row" style="${columns}"><div>Stack</div>${majors
    .map((major) => `<div class="tool-cell">${headerHtmlOf(major)}</div>`)
    .join('')}</div>`;
  const rows = stacks
    .map((stack) => {
      const id = escapeHtml(stack.id);
      return `<div class="stack-row tool-row" style="${columns}"><div><a href="/stacks/stack_reports/${id}"><code>${id}</code></a></div>${majors.map((major) => renderCell(stack, major)).join('')}</div>`;
    })
    .join('');
  return `<div class="tool-table-scroll"><div class="stack-list tool-stack-list">${header}${rows}</div></div>`;
};

const renderVariantSwitch = (variants) =>
  `<div class="tool-variant-switch" role="group" aria-label="Versions shown">${variants
    .map(
      ({ key, labelHtml, title }, index) =>
        `<button type="button" data-variant="${key}" aria-pressed="${index === 0}"${title ? ` title="${escapeHtml(title)}"` : ''}>${labelHtml}</button>`,
    )
    .join('')}</div>`;

/**
 * Renders the Xcode and Linux tables of a tool overview.
 * @param {ToolStack[]} stacks
 * @param {{
 *  legendHtml: string;
 *  headerHtmlOf?: (major: string) => string;
 *  columnWidth?: string;
 *  xcodeVariants?: ToolVariant[];
 * }} options - with `xcodeVariants` the Xcode table has a switch above it: the first variant is the row itself, the
 *   others come from the rows' `alternatives` (rows without one are left out of that variant)
 * @returns {string | null} null when there is nothing to show
 */
export const renderToolMatrix = (
  stacks,
  { legendHtml, headerHtmlOf = (major) => major, columnWidth = '4.5rem', xcodeVariants = [] },
) => {
  const xcode = stacks.filter((stack) => stack.id.startsWith('osx-')).sort(compareXcode);
  const linux = stacks.filter((stack) => !stack.id.startsWith('osx-')).sort(compareLinux);
  if (xcode.length === 0 && linux.length === 0) return null;

  const table = (list) => renderTable(list, headerHtmlOf, columnWidth);
  const xcodeSection = () => {
    if (xcodeVariants.length < 2) return `<h3 class="stacks-heading-h3">Xcode</h3>${table(xcode)}`;
    const views = xcodeVariants.map(({ key }, index) => {
      const list = xcode
        .map((stack) => (index === 0 ? stack : stack.alternatives && { id: stack.id, ...stack.alternatives[key] }))
        .filter((stack) => stack && Object.keys(stack.cells).length > 0);
      return `<div class="tool-variant" data-variant="${key}"${index === 0 ? '' : ' hidden'}>${table(list)}</div>`;
    });
    // the switch sits in the line of the heading, on the right
    return `<div class="tool-variants"><div class="tool-section-header"><h3 class="stacks-heading-h3">Xcode</h3>${renderVariantSwitch(xcodeVariants)}</div>${views.join('')}</div>`;
  };

  return `<p class="tool-legend">${legendHtml}</p>${xcode.length ? xcodeSection() : ''}${
    linux.length ? `<h3 class="stacks-heading-h3">Linux</h3>${table(linux)}` : ''
  }`;
};
