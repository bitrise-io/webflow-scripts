import { describe, it, expect } from 'vitest';
import {
  parseJavaDefault,
  parseJavaReleaseStatuses,
  parseJavaStacks,
  renderJavaToolsTables,
} from '../../../src/js/stacks/renderJavaTools';

const row = (id, def, items) =>
  `<tr><td><code>${id}</code></td><td>${def}</td><td><ul>${items.map((v) => `<li>${v}</li>`).join('')}</ul></td></tr>`;
const note = '/Users/vagrant/.jenv/version';
const content = `<table><tr><th>Stack ID</th><th>Default version</th><th>Installed</th></tr>
${row('osx-xcode-26.0.x', ` 17 (set by ${note})`, ['system', '11', '11.0', '11.0.28', ` 17 (set by ${note})`, '17.0', '17.0.16', '21', '21.0', '21.0.8', 'temurin64-11.0.28', 'temurin64-17.0.16'])}
${row('linux-docker-android-22.04', 'java-17-openjdk', ['java-11-openjdk', 'java-17-openjdk', 'java-8-openjdk'])}
</table>`;

describe('parseJavaDefault', () => {
  it('reads the major and the note', () => {
    expect(parseJavaDefault(` 17 (set by ${note})`)).toEqual({ major: '17', note: `set by ${note}` });
    expect(parseJavaDefault('java-17-openjdk')).toEqual({ major: '17', note: null });
    expect(parseJavaDefault('system')).toBeNull();
  });
});

describe('parseJavaStacks', () => {
  const [xcode, linux] = parseJavaStacks(content);

  it('keeps the most specific version of each major and leaves out system', () => {
    expect(xcode.versions).toEqual({ 11: '11.0.28', 17: '17.0.16', 21: '21.0.8' });
    expect(linux.versions).toEqual({ 8: '8', 11: '11', 17: '17' });
  });

  it('collects the Temurin builds and the default note', () => {
    expect(xcode.temurin).toEqual({ 11: '11.0.28', 17: '17.0.16' });
    expect(xcode).toMatchObject({ defaultMajor: '17', defaultNote: `set by ${note}` });
    expect(linux).toMatchObject({ defaultMajor: '17', defaultNote: null });
  });
});

describe('renderJavaToolsTables', () => {
  const html = renderJavaToolsTables(content, '/images/temurin-logo.webp');
  const variant = (key) =>
    html.match(new RegExp(`<div class="tool-variant" data-variant="${key}"[^>]*>(.*?)</div></div></div>`, 's'))[1];

  it('has a column per major, not one for Temurin, and no marker in the cells', () => {
    ['8', '11', '17', '21'].forEach((major) => expect(html).toContain(`<div class="tool-cell">${major}</div>`));
    expect(html).not.toContain('tool-version">temurin64'); // the Temurin names are no cell labels
    expect(html).not.toContain('tool-flag');
  });

  it('has a Standard / Temurin switch above the macOS table only', () => {
    expect(html.match(/class="tool-variant-switch"/g)).toHaveLength(1);
    expect(html).toMatch(
      /<div class="tool-section-header"><h3 class="stacks-heading-h3">macOS<\/h3><div class="tool-variant-switch"/,
    );
    expect(html.indexOf('tool-variant-switch')).toBeLessThan(html.indexOf('>Linux</h3>'));
    expect(html).toContain('<img src="/images/temurin-logo.webp" alt="" class="tool-variant-logo" />Temurin');
  });

  it('shows the plain versions first and the Temurin builds in the other view', () => {
    expect(variant('standard')).toContain('17.0.16');
    expect(variant('standard')).not.toContain('hidden');
    expect(html).toMatch(/data-variant="temurin" hidden>/);
    expect(variant('temurin')).toContain('<span class="tool-version">17.0.16</span>');
    expect(variant('temurin')).not.toContain('>21.0.8<'); // fixture has no Temurin 21
  });

  it('puts the default note in a popover of the default cell, only in the standard view', () => {
    expect(variant('standard')).toContain(`Default version, set by ${note}`);
    expect(variant('standard')).toContain('is-default');
    expect(variant('temurin')).not.toContain('is-default');
    expect(variant('temurin')).not.toContain('tool-popover');
  });

  it('marks the default in the Temurin view when a Temurin name is the default', () => {
    const temurinDefault = content.replace(` 17 (set by ${note})</td><td>`, 'temurin64-17.0.16</td><td>');
    const result = renderJavaToolsTables(temurinDefault, '/x.webp');
    expect(result).toMatch(/data-variant="temurin" hidden>.*is-default/s);
  });

  it('returns null when nothing can be parsed', () => {
    expect(renderJavaToolsTables('<p>nothing</p>', '/x.webp')).toBeNull();
  });
});

describe('parseJavaReleaseStatuses', () => {
  const cells = (values, tag = 'td') => `<tr>${values.map((v) => `<${tag}>${v}</${tag}>`).join('')}</tr>`;
  const adoptium = `<table>${cells(['Java Version', 'First', 'Latest', 'Next', 'End of Availability [1]'], 'th')}
${cells(['Java 27', 'Sep 2026', 'Nov 2026<br>jdk-27.0.1', 'Jan 2027<br>jdk-27.0.2', 'Mar 2027'])}
${cells(['Java 26', 'Mar 2026', 'Aug 2026<br>jdk-26.0.2', 'EOSL[2]', 'Sep 2026'])}
${cells(['Java 25 (LTS)', 'Sep 2025', 'Nov 2026', 'Jan 2027', 'At least Sep 2033'])}
${cells(['Java 21 (LTS)', 'Sep 2023', 'Nov 2026', 'Jan 2027', 'At least Sep 2031'])}
${cells(['Java 17 (LTS)', 'Sep 2021', 'Nov 2026', 'Jan 2027', 'At least Jan 2029'])}
${cells(['Java 8 (LTS)', 'Mar 2014', 'Nov 2026', 'Jan 2027', 'At least Dec 2026'])}
${cells(['Java 7 (LTS)', 'Jul 2011', 'Jan 2020', 'EOSL', 'Sep 2022'])}</table>`;
  const oracle = `<table>${cells(['Release', 'GA Date', 'Premier Support Until', 'Extended Support Until'], 'th')}
${cells(['8 (LTS)**', 'March 2014', 'March 2022', 'December 2030*****'])}
${cells(['17 (LTS)', 'September 2021', 'September 2026****', 'September 2029****'])}
${cells(['21 (LTS)', 'September 2023', 'September 2028****', 'September 2031****'])}
${cells(['25 (LTS)', 'September 2025', 'September 2030****', 'September 2033****'])}</table>`;
  const now = new Date('2026-12-01');

  it('uses Adoptium for LTS and EOL and Oracle for premier versus extended support', () => {
    expect(parseJavaReleaseStatuses(adoptium, oracle, now)).toEqual({
      27: 'current',
      26: 'eol',
      25: 'active',
      21: 'active',
      17: 'maintenance',
      8: 'maintenance',
      7: 'eol',
    });
  });

  it('lets a version end when its end of availability has passed', () => {
    expect(parseJavaReleaseStatuses(adoptium, oracle, new Date('2027-01-15'))[8]).toBe('eol');
  });

  it('keeps LTS versions active without the Oracle roadmap', () => {
    expect(parseJavaReleaseStatuses(adoptium, null, now)).toMatchObject({ 17: 'active', 25: 'active' });
  });

  it('returns nothing for a page in an unknown shape', () => {
    expect(parseJavaReleaseStatuses('<html></html>', '<html></html>', now)).toEqual({});
  });

  it('marks the column headings of the tables', () => {
    const html = renderJavaToolsTables(content, '/x.webp', { 11: 'maintenance', 17: 'active' });
    expect(html).toContain('release-status is-maintenance" title="LTS, in Oracle Extended Support">LTS');
    expect(html).toContain('release-status is-active"');
  });
});
