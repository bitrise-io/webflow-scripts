import { describe, it, expect } from 'vitest';
import {
  parseRubyReleaseStatuses,
  parseRubyStacks,
  renderRubyToolsTables,
} from '../../../src/js/stacks/renderRubyTools';

const row = (id, def, items) =>
  `<tr><td><code>${id}</code></td><td>${def}</td><td><ul>${items.map((v) => `<li>${v}</li>`).join('')}</ul></td></tr>`;
const content = `<table><tr><th>Stack ID</th><th>Default version</th><th>Installed</th></tr>
${row('osx-xcode-27.0.x', '4.0', ['3.3.12', '3.3', '3.4.10', '3.4', '3', '4.0.6', '4.0', '4'])}
${row('linux-docker-android-22.04', '3.3', ['3', '3.2', '3.2.5', '3.3', '3.3.7'])}
</table>`;

describe('parseRubyStacks', () => {
  const [xcode, linux] = parseRubyStacks(content);

  it('maps the branches to the installed version and leaves out the bare major', () => {
    expect(xcode.versions).toEqual({ 3.3: '3.3.12', 3.4: '3.4.10', '4.0': '4.0.6' });
    expect(linux.versions).toEqual({ 3.2: '3.2.5', 3.3: '3.3.7' });
    expect(xcode.defaultBranch).toBe('4.0');
  });
});

describe('parseRubyReleaseStatuses', () => {
  const block = (version, status) =>
    `<h3 id="ruby">Ruby ${version}</h3><p>status: ${status}<br />\nrelease date: 2024-12-25<br />\nEOL: TBD</p>`;
  const page = `<html><body>${block('4.1', 'preview')}${block('4.0', 'normal maintenance')}${block('3.3', 'legacy maintenance')}${block('3.2', 'eol')}${block('2.0.0', 'eol')}</body></html>`;

  it('maps the maintenance phases', () => {
    expect(parseRubyReleaseStatuses(page)).toEqual({
      4.1: 'current',
      '4.0': 'active',
      3.3: 'maintenance',
      3.2: 'eol',
      '2.0': 'eol',
    });
  });

  it('returns nothing for a page in an unknown shape', () => {
    expect(parseRubyReleaseStatuses('<html></html>')).toEqual({});
  });
});

describe('renderRubyToolsTables', () => {
  it('has a column per branch in natural order, the default highlighted and a badge per phase', () => {
    const html = renderRubyToolsTables(content, { 3.3: 'maintenance', '4.0': 'active' });
    expect(html.indexOf('>3.3<')).toBeLessThan(html.indexOf('>4.0<'));
    expect(html).toContain('<span class="tool-version">4.0.6</span>');
    expect(html).toContain(
      'release-status is-maintenance" title="Legacy maintenance: security fixes and selected bug fixes">Legacy',
    );
    expect(html).toContain('release-status is-active" title="Normal maintenance: bug fixes and security fixes">Normal');
  });

  it('returns null when nothing can be parsed', () => {
    expect(renderRubyToolsTables('<p>nothing</p>')).toBeNull();
  });
});
