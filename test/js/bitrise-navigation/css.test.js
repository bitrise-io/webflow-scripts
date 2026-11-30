import { describe, it, expect } from 'vitest';
import { processCSS, buildShadowCSS, ROOT_CLASS } from '../../../src/js/bitrise-navigation/css';

describe('processCSS', () => {
  it('rewrites :root to :host', () => {
    expect(processCSS(':root{--a:1}').css).toBe(':host{--a:1}');
  });

  it('points body:has() state rules at the shadow root wrapper, where :host:has() cannot see the markup', () => {
    const { css } = processCSS(
      `body:has(.nav_dropdown_component>[aria-expanded=true]) .nav_dropdown_backdrop{opacity:1}` +
        `.x{color:red}body:has(.nav_links_item:hover) .nav_links_link{opacity:.75}`,
    );
    expect(css).toBe(
      `.${ROOT_CLASS}:has(.nav_dropdown_component>[aria-expanded=true]) .nav_dropdown_backdrop{opacity:1}` +
        `.x{color:red}.${ROOT_CLASS}:has(.nav_links_item:hover) .nav_links_link{opacity:.75}`,
    );
  });

  it('drops the mobile menu scroll lock, which would clip the menu inside the shadow root', () => {
    const { css } = processCSS(
      '.a{color:red}body:has(.nav_component .nav_btn_wrap.w--open){overflow:hidden}.b{color:blue}',
    );
    expect(css).toBe('.a{color:red}.b{color:blue}');
  });

  it('extracts @font-face rules so they can be injected into the document', () => {
    const face = '@font-face{font-family:X;src:url(https://f.test/x.woff)}';
    const { css, fontFaces } = processCSS(`.a{color:red}${face}`);
    expect(fontFaces).toEqual([face]);
    expect(css).toBe('.a{color:red}');
  });
});

describe('buildShadowCSS', () => {
  it('makes the host sticky unless it is a footer or static', () => {
    expect(buildShadowCSS('', 'sticky')).toContain('position: sticky');
    expect(buildShadowCSS('', 'smart')).toContain('transition: transform');
    expect(buildShadowCSS('', 'footer')).not.toContain('position: sticky');
    expect(buildShadowCSS('', 'static')).not.toContain('position: sticky');
  });
});
