import { createRequire } from 'module';
import { describe, it, expect, vi, afterEach } from 'vitest';

const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const {
  inlineIconSprites,
  rewriteCSSUrls,
  inlineFonts,
  CSS_HREF_PATTERNS,
  NAV_SELECTOR,
  FOOTER_SELECTOR,
} = require('../../../src/js/bitrise-navigation/build.js');

const SHEET = 'https://bitrise.io/_astro/webflow-css.abc.css';

describe('rewriteCSSUrls', () => {
  it('makes root-relative and relative urls absolute, keeping quotes', () => {
    const css = `a{background:url(/wf/a.svg)}b{background:url("../img/b.png")}c{background:url('c.png')}`;
    expect(rewriteCSSUrls(css, SHEET)).toBe(
      `a{background:url(https://bitrise.io/wf/a.svg)}b{background:url("https://bitrise.io/img/b.png")}c{background:url('https://bitrise.io/_astro/c.png')}`,
    );
  });

  it('leaves absolute, protocol-relative and data urls alone', () => {
    const css = `a{background:url(https://x.test/a.svg)}b{background:url(//x.test/b.svg)}c{background:url(data:image/png;base64,AAA=)}`;
    expect(rewriteCSSUrls(css, SHEET)).toBe(css);
  });
});

describe('inlineFonts', () => {
  afterEach(() => vi.unstubAllGlobals());

  const face = (family, file, style = 'normal') =>
    `@font-face{font-family:${family};src:url(https://bitrise.io/fonts/${file})format("woff");font-weight:400;font-style:${style}}`;

  it('embeds the upright faces of the used families and leaves everything else as it is', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, arrayBuffer: async () => Buffer.from('FONT').buffer }));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    const used = face('TT Norms Pro', 'TTNormsPro-Normal.woff');
    const italic = face('TT Norms Pro', 'TTNormsPro-NormalItalic.woff', 'italic');
    const alias = face('TTNorms', 'TTNormsPro-Normal.woff');
    const result = await inlineFonts(`${used}${italic}${alias}.x{color:red}`);

    expect(result).toContain('data:font/woff;base64,');
    expect(result).toContain(italic);
    expect(result).toContain(alias);
    expect(result).not.toContain(used);
    expect(result.endsWith('.x{color:red}')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('selectors', () => {
  it('match the markup of the current homepage', () => {
    expect(NAV_SELECTOR).toBe('.nav_component');
    expect(FOOTER_SELECTOR).toBe('footer.footer_wrap');
    const hrefs = [
      '/wf/css/test-e93bfd.shared.695e2f07c88806137e8d8282.9535ad3db.css',
      '/_astro/webflow-css.BU5eakDS.css',
    ];
    hrefs.forEach((href, i) => expect(CSS_HREF_PATTERNS[i].test(href)).toBe(true));
    expect(CSS_HREF_PATTERNS.some((p) => p.test('/_astro/_..CuM9OnlT.css'))).toBe(false);
  });
});

describe('inlineIconSprites', () => {
  const SPRITE_URL = 'https://bitrise.io/data/nav-icons-abc.svg';
  const sprite =
    '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="a" overflow="visible"><path d="M0 0"/></symbol>' +
    '<symbol id="b"><path d="M1 1"/></symbol><symbol id="unused"><path d="M2 2"/></symbol></svg>';

  afterEach(() => vi.unstubAllGlobals());

  it('points <use> at local ids and returns a sprite with only the symbols that are used', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, text: async () => sprite }));
    vi.stubGlobal('fetch', fetchMock);
    const { document } = new JSDOM(
      `<div><svg><use href="${SPRITE_URL}#a"></use></svg><svg><use href="${SPRITE_URL}#b"></use></svg>` +
        `<svg><use href="${SPRITE_URL}#a"></use></svg><svg><use href="#local"></use></svg></div>`,
    ).window;
    const element = document.querySelector('div');

    const result = await inlineIconSprites(element);

    expect([...element.querySelectorAll('use')].map((u) => u.getAttribute('href'))).toEqual([
      '#a',
      '#b',
      '#a',
      '#local',
    ]);
    expect(result).toContain('<symbol id="a"');
    expect(result).toContain('<symbol id="b"');
    expect(result).not.toContain('unused');
    expect(result.match(/<symbol id="a"/g)).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns nothing when the element has no external icons', async () => {
    const { document } = new JSDOM('<div><svg><use href="#local"></use></svg></div>').window;
    expect(await inlineIconSprites(document.querySelector('div'))).toBe('');
  });
});
