import { describe, it, expect } from 'vitest';
import { renderStatusScript } from '../../../src/js/stacks/releaseStatus';
import {
  parseNodeReleaseStatuses,
  parseNodeStacks,
  renderNodeToolsTables,
} from '../../../src/js/stacks/renderNodeTools';

const row = (id, def, versions) =>
  `<tr><td><code>${id}</code></td><td>${def}</td><td><ul>${versions.map((v) => `<li>${v}</li>`).join('')}</ul></td></tr>`;
const content = `<blockquote>intro</blockquote><table><tr><th>Stack ID</th><th>Default version</th><th>Installed</th></tr>
${row('osx-xcode-26.0.x', '22', ['22.18.0', '22.18', '22', '24.6.0', '24.6', '24', 'lts'])}
${row('osx-xcode-27.0.x', '24', ['24.19.0', '24.19', '24', 'lts'])}
${row('ubuntu-noble-24.04-bitrise-2025-android', '24', ['22', '22.22', '24', '24.13.0', 'lts'])}
</table>`;

describe('parseNodeStacks', () => {
  it('maps majors to the installed full version', () => {
    const stacks = parseNodeStacks(content);
    expect(stacks).toHaveLength(3);
    expect(stacks[0]).toEqual({
      id: 'osx-xcode-26.0.x',
      defaultMajor: '22',
      versions: { 22: '22.18.0', 24: '24.6.0' },
    });
    expect(stacks[2].versions).toEqual({ 22: '22', 24: '24.13.0' });
  });
});

describe('renderNodeToolsTables', () => {
  const html = renderNodeToolsTables(content);

  it('renders separate Xcode and Linux tables, newest Xcode first', () => {
    expect(html).toContain('>macOS</h3>');
    expect(html).toContain('>Linux</h3>');
    expect(html.indexOf('osx-xcode-27.0.x')).toBeLessThan(html.indexOf('osx-xcode-26.0.x'));
    expect(html.indexOf('osx-xcode-26.0.x')).toBeLessThan(html.indexOf('ubuntu-noble'));
  });

  it('has a column per major version, ticks, and highlights the default', () => {
    expect(html).toContain('<div class="tool-cell">22</div>');
    expect(html).toContain('<div class="tool-cell">24</div>');
    expect(html.match(/is-default/g)).toHaveLength(3); // one default cell per stack
  });

  it('returns null when nothing can be parsed', () => {
    expect(renderNodeToolsTables('<p>nothing</p>')).toBeNull();
  });
});

describe('release statuses', () => {
  // the shape of the Next.js payload of nodejs.org/en/about/previous-releases (quotes escaped inside a JS string)
  const entry = (status, isMaintenance, major) =>
    `{\\"status\\":\\"${status}\\",\\"isMaintenance\\":${isMaintenance},\\"major\\":${major},\\"version\\":\\"${major}.0.0\\"}`;
  const page = `<script>self.__next_f.push([1,"[${[
    entry('Alpha', false, 27),
    entry('LTS', false, 26),
    entry('EOL', false, 25),
    entry('LTS', true, 24),
    entry('LTS', true, 22),
    entry('EOL', false, 20),
  ].join(',')}]"])</script>`;

  it('maps the phases of the majors', () => {
    expect(parseNodeReleaseStatuses(page)).toEqual({
      26: 'active',
      25: 'eol',
      24: 'maintenance',
      22: 'maintenance',
      20: 'eol',
    });
  });

  it('returns nothing for a page in an unknown shape', () => {
    expect(parseNodeReleaseStatuses('<html></html>')).toEqual({});
  });

  it('round-trips through the embedded script tag', () => {
    const tag = renderStatusScript({ 22: 'maintenance', 24: '</script>' });
    expect(tag).not.toContain('</script>"');
    expect(tag.startsWith('<script type="application/json" id="release-status">')).toBe(true);
  });

  it('marks the column headings, LTS green when active and yellow in maintenance', () => {
    const html = renderNodeToolsTables(content, { 22: 'maintenance', 24: 'active' });
    expect(html).toContain('release-status is-maintenance" title="Maintenance LTS">LTS');
    expect(html).toContain('release-status is-active" title="Active LTS">LTS');
    expect(renderNodeToolsTables(content, { 22: 'eol' })).toContain('>EOL</span>');
    expect(renderNodeToolsTables(content, null)).not.toContain('release-status');
  });
});
