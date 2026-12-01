import { describe, it, expect } from 'vitest';
import { parseGoReleaseStatuses, renderGoToolsTables } from '../../../src/js/stacks/renderGoTools';

const row = (id, def, items) =>
  `<tr><td><code>${id}</code></td><td>${def}</td><td><ul>${items.map((v) => `<li>${v}</li>`).join('')}</ul></td></tr>`;
const content = `<table><tr><th>Stack ID</th><th>Default version</th><th>Installed</th></tr>
${row('osx-xcode-27.0.x', '1.27', ['1.26.7', '1.26', '1.27.0', '1.27', '1'])}
${row('linux-docker-android-22.04', '1.21', ['1', '1.21', '1.21.13', '1.22', '1.22.7'])}
</table>`;

describe('parseGoReleaseStatuses', () => {
  const page = ['1.27.0', '1.27.1', '1.26.0', '1.26.2', '1.25.0', '1.9', '1.10.0']
    .map((version) => `<h2 id="go${version}">go${version}</h2>`)
    .join('');

  it('supports the two latest releases and ends everything older', () => {
    expect(parseGoReleaseStatuses(page)).toEqual({
      1.27: 'active',
      1.26: 'active',
      1.25: 'eol',
      '1.10': 'eol',
      1.9: 'eol',
    });
  });

  it('returns nothing for a page in an unknown shape', () => {
    expect(parseGoReleaseStatuses('<html></html>')).toEqual({});
  });
});

describe('renderGoToolsTables', () => {
  const html = renderGoToolsTables(content, { 1.21: 'eol', 1.26: 'active', 1.27: 'active' });

  it('has a column per release in natural order and highlights the default', () => {
    expect(html.indexOf('>1.26<')).toBeLessThan(html.indexOf('>1.27<'));
    expect(html).toContain('<span class="tool-version">1.27.0</span>');
    expect(html.match(/is-default/g)).toHaveLength(2);
  });

  it('badges the supported releases and the end of life ones', () => {
    expect(html).toContain('release-status is-active" title="Supported: one of the two latest Go releases">Supported');
    expect(html).toContain('release-status is-eol"');
  });

  it('returns null when nothing can be parsed', () => {
    expect(renderGoToolsTables('<p>nothing</p>')).toBeNull();
  });
});
