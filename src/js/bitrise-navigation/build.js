const crypto = require('crypto');
const fs = require('fs');
const { JSDOM } = require('jsdom');

const FETCH_TIMEOUT_MS = 30000;
const SOURCE_URL = 'https://bitrise.io/';

// Selectors & patterns — centralised so they're easy to update when the site markup changes.
// The homepage is an Astro site that embeds the Webflow-exported design, so the styles the navigation and footer
// need are split across two stylesheets: Webflow's shared CSS and Astro's `webflow-css` bundle (which holds the
// nav/footer rules and the design tokens). Both are required, and they must be concatenated in page order.
const VERSION = 'v3';
const NAV_SELECTOR = '.nav_component';
const FOOTER_SELECTOR = 'footer.footer_wrap';
const CSS_HREF_PATTERNS = [/\/wf\/css\/[^?#]*\.shared\.[^?#]*\.css/, /\/_astro\/webflow-css\.[^?#]*\.css/];
// Webflow's shared stylesheet used to be a <link>; the homepage now inlines it as <style data-webflow-css="...">.
// Either form satisfies the first pattern.
const WEBFLOW_INLINE_STYLE_SELECTOR = 'style[data-webflow-css]';
const TARGET_ORIGIN = 'https://bitrise.io';
// The site serves its fonts without CORS headers, so a page on any other origin (docs, app, support) cannot load
// them by URL. The upright faces of the families the navigation and footer actually use are embedded in the CSS as
// data: URIs instead. (Other faces in the stylesheet, like the italics or the `TTNorms` alias, are unused here.)
const INLINE_FONT_FAMILIES = ['TT Norms Pro', 'IBM Plex Mono'];

const ABSOLUTE_URL_RE = /^(https?:\/\/|\/\/|#|mailto:|tel:|javascript:|data:)/i;

/**
 * Try to resolve a URL against TARGET_ORIGIN. Returns the original on failure.
 * @param {string} url
 * @returns {string}
 */
function resolveURL(url) {
  try {
    return new URL(url, TARGET_ORIGIN).href;
  } catch {
    return url;
  }
}

/**
 * Rewrite relative and root-relative URLs in a DOM element to be absolute,
 * so the extracted HTML works when embedded on any domain.
 * Skips URLs that are already absolute, protocol-relative, anchors, or
 * use special schemes (mailto, tel, javascript, data).
 * @param {Element} element
 */
function rewriteURLs(element) {
  [...element.querySelectorAll('*')].forEach((el) => {
    ['href', 'src'].forEach((attr) => {
      const value = el.getAttribute(attr);
      if (value && !ABSOLUTE_URL_RE.test(value)) {
        el.setAttribute(attr, resolveURL(value));
      }
    });

    const srcset = el.getAttribute('srcset');
    if (srcset) {
      el.setAttribute(
        'srcset',
        srcset
          .split(',')
          .map((entry) => {
            const parts = entry.trim().split(/\s+/);
            if (parts[0] && !ABSOLUTE_URL_RE.test(parts[0])) {
              parts[0] = resolveURL(parts[0]);
            }
            return parts.join(' ');
          })
          .join(', '),
      );
    }
  });
}

/**
 * Fetch with a timeout and automatic ok-check.
 * @param {string} url
 * @param {string} label - human-readable label for error messages
 * @returns {Promise<Response>}
 */
async function safeFetch(url, label) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`${label} returned ${response.status} ${response.statusText}`);
  }
  process.stdout.write(`Fetching ${label}: \x1b[32mdone\x1b[0m\n`);
  return response;
}

const CSS_URL_RE = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;

/**
 * Rewrite relative and root-relative `url()` references in CSS (fonts, background images) to absolute URLs.
 * The CSS ends up on a different origin than the site, where root-relative paths would 404.
 * @param {string} css
 * @param {string} cssUrl - absolute URL the stylesheet was fetched from; relative references resolve against it
 * @returns {string}
 */
function rewriteCSSUrls(css, cssUrl) {
  return css.replace(CSS_URL_RE, (match, quote, url) => {
    if (ABSOLUTE_URL_RE.test(url)) return match;
    try {
      return `url(${quote}${new URL(url, cssUrl).href}${quote})`;
    } catch {
      return match;
    }
  });
}

const FONT_FACE_RE = /@font-face\s*\{[^}]*\}/g;
const FONT_MIME = { woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf' };

/**
 * Embed the font files of the INLINE_FONT_FAMILIES @font-face rules as base64 data: URIs (the CSS must already
 * have absolute URLs).
 * @param {string} css
 * @returns {Promise<string>}
 */
async function inlineFonts(css) {
  const rules = [...new Set(css.match(FONT_FACE_RE) || [])].filter((rule) => {
    const family = /font-family:\s*["']?([^;"'}]+)/.exec(rule)?.[1].trim();
    return INLINE_FONT_FAMILIES.includes(family) && !/font-style:\s*(italic|oblique)/.test(rule);
  });
  const isRemote = (url) => /^https?:\/\//i.test(url);
  const urls = [...new Set(rules.flatMap((rule) => [...rule.matchAll(CSS_URL_RE)].map((m) => m[2]).filter(isRemote)))];
  const dataUris = new Map(
    await Promise.all(
      urls.map(async (url) => {
        const response = await safeFetch(url, `font ${url.split('/').pop()}`);
        const mime = FONT_MIME[url.split('.').pop()] || 'application/octet-stream';
        return [url, `data:${mime};base64,${Buffer.from(await response.arrayBuffer()).toString('base64')}`];
      }),
    ),
  );
  return rules.reduce((result, rule) => {
    const inlined = rule.replace(CSS_URL_RE, (match, quote, url) =>
      dataUris.has(url) ? `url(${dataUris.get(url)})` : match,
    );
    return result.split(rule).join(inlined);
  }, css);
}

const ICON_USE_RE = /^(https?:\/\/[^#]+)#(.+)$/;

/**
 * Browsers refuse to render <use href="https://bitrise.io/…/sprite.svg#icon"> on any other origin (and the file is
 * served without CORS headers), so the dropdown icons would be missing on docs, app, support, etc. Inline the
 * symbols that the element uses instead: its <use> elements are pointed at local `#id` references and the returned
 * <svg> sprite holds the symbols. The caller appends the sprite next to the element's markup.
 * The element's URLs must already be absolute.
 * @param {Element} element
 * @returns {Promise<string>} the sprite markup, or an empty string when the element uses no external icons
 */
async function inlineIconSprites(element) {
  const uses = [...element.querySelectorAll('use[href]')].filter((use) => ICON_USE_RE.test(use.getAttribute('href')));
  const spriteUrls = [...new Set(uses.map((use) => ICON_USE_RE.exec(use.getAttribute('href'))[1]))];
  const sprites = new Map(
    await Promise.all(
      spriteUrls.map(async (url) => {
        const response = await safeFetch(url, `icons ${url.split('/').pop()}`);
        return [url, await response.text()];
      }),
    ),
  );

  const symbols = new Map(); // "url#id" -> symbol markup to embed, or '' when the id already exists locally
  uses.forEach((use) => {
    const [, url, id] = ICON_USE_RE.exec(use.getAttribute('href'));
    const key = `${url}#${id}`;
    if (!symbols.has(key)) {
      const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const symbol = new RegExp(`<symbol\\b[^>]*\\bid="${escaped}"[^>]*>[\\s\\S]*?</symbol>`).exec(sprites.get(url));
      if (element.querySelector(`[id="${id}"]`)) symbols.set(key, '');
      else if (symbol) symbols.set(key, symbol[0]);
      else process.stdout.write(`\x1b[33micon ${id} not found in ${url}\x1b[0m\n`);
    }
    if (symbols.has(key)) use.setAttribute('href', `#${id}`);
  });

  const used = [...new Set(symbols.values())].filter(Boolean);
  return used.length
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">${used.join('')}</svg>`
    : '';
}

/**
 * Build the navigation loader script.
 *
 * Fetches the Webflow source page, extracts the nav component HTML via
 * DOM parsing (not regex), finds the shared CSS URL, and writes a JS
 * loader file that the consumer script injects at runtime.
 */
async function buildNavigation() {
  const outputPath = process.argv[2];
  if (!outputPath) {
    process.stderr.write('Usage: node build.js <output-path>\n');
    process.exit(1);
  }

  const errors = [];
  const html = {};
  let css = null;
  let inlineCss = null;

  // --- Fetch & parse the source page ---
  const pageResponse = await safeFetch(SOURCE_URL, SOURCE_URL);
  const pageText = await pageResponse.text();
  const dom = new JSDOM(pageText);
  const { document } = dom.window;

  // --- Extract navigation HTML via DOM ---
  process.stdout.write(`Extracting navigation HTML: `);
  const navElement = document.querySelector(NAV_SELECTOR);
  if (!navElement) {
    process.stdout.write(`\x1b[33mnot found\x1b[0m\n`);
    errors.push(`Navigation element matching "${NAV_SELECTOR}" not found`);
  } else {
    process.stdout.write(`\x1b[32mdone\x1b[0m\n`);
    rewriteURLs(navElement);
    const navIcons = await inlineIconSprites(navElement);

    // Extract inline <style> blocks from w-embed divs inside the nav.
    // These contain nav-specific CSS (animations, variables, responsive rules)
    // that isn't in the shared CSS file. We strip them from the HTML and
    // include them as separate CSS so processCSS can rewrite selectors.
    const inlineStyles = [];
    navElement.querySelectorAll('style').forEach((styleEl) => {
      inlineStyles.push(styleEl.textContent);
      styleEl.parentNode.removeChild(styleEl);
    });
    inlineCss = inlineStyles.join('\n') || null;

    // Include backdrop siblings that live outside <nav> but are needed in shadow DOM.
    const backdrops = [];
    for (let el = navElement.nextElementSibling; el; el = el.nextElementSibling) {
      if (el.classList.contains('nav_dropdown_backdrop') || el.classList.contains('nav_menu_backdrop')) {
        backdrops.push(el.outerHTML);
      }
    }
    html.nav = navElement.outerHTML + backdrops.join('') + navIcons;
  }

  process.stdout.write(`Extracting footer HTML: `);
  const footerElement = document.querySelector(FOOTER_SELECTOR);
  if (!footerElement) {
    process.stdout.write(`\x1b[33mnot found\x1b[0m\n`);
    errors.push(`Footer element matching "${FOOTER_SELECTOR}" not found`);
  } else {
    process.stdout.write(`\x1b[32mdone\x1b[0m\n`);
    rewriteURLs(footerElement);
    html.footer = footerElement.outerHTML + (await inlineIconSprites(footerElement));
  }

  // --- Collect the styles ---
  // Page order is kept so the cascade matches the site. Every pattern must match one stylesheet. Inline <style>
  // blocks in the head are Astro's component styles, which include some of the navigation rules
  // (e.g. `.nav_desktop_inner { display: contents }`), so they are included too.
  process.stdout.write(`Finding CSS: `);
  const headStyles = [...document.head.querySelectorAll('link[rel="stylesheet"][href], style')];
  const sources = [];
  CSS_HREF_PATTERNS.forEach((pattern) => {
    const link = headStyles.find((el) => el.tagName === 'LINK' && pattern.test(el.getAttribute('href')));
    if (link) {
      sources.push({
        el: link,
        url: new URL(link.getAttribute('href'), SOURCE_URL).href,
      });
    } else if (pattern === CSS_HREF_PATTERNS[0] && document.head.querySelector(WEBFLOW_INLINE_STYLE_SELECTOR)) {
      // Inlined: picked up below with the other head <style> blocks.
    } else {
      errors.push(`CSS <link> matching ${pattern} not found`);
    }
  });
  headStyles.filter((el) => el.tagName === 'STYLE').forEach((el) => sources.push({ el, url: SOURCE_URL }));
  sources.sort((a, b) => headStyles.indexOf(a.el) - headStyles.indexOf(b.el));
  process.stdout.write(
    errors.some((e) => e.startsWith('CSS <link>')) ? `\x1b[33mnot found\x1b[0m\n` : `\x1b[32mdone\x1b[0m\n`,
  );

  const stylesheets = await Promise.all(
    sources.map(async ({ el, url }) => {
      if (el.tagName !== 'LINK') return rewriteCSSUrls(el.textContent, url);
      const response = await safeFetch(url, `CSS ${new URL(url).pathname.split('/').pop()}`);
      return rewriteCSSUrls(await response.text(), url);
    }),
  );
  if (stylesheets.length > 0) {
    css = await inlineFonts(stylesheets.join('\n'));
  }

  // --- Build the output ---
  // The version is derived from the content, not the build time, so rebuilding an unchanged page produces a
  // byte-identical file (the release step hashes it, and an unchanged hash means nothing needs to be deployed).
  const payload = {
    html,
    css,
    inlineCss,
    error: errors.length > 0 ? errors : null,
  };
  const contentHash = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 10);
  const navigationData = { ...payload, version: `${VERSION}-${contentHash}` };

  // Escape </script> sequences so the output is safe to inline if needed.
  const jsonPayload = JSON.stringify(navigationData).replace(/<\/script>/gi, '<\\/script>');

  const output = `((data) => {
  if (window.bitriseNavigationLoaded) {
    window.bitriseNavigationLoaded(data);
  }
})(${jsonPayload})`;

  process.stdout.write(`Writing ${outputPath}: `);
  await fs.promises.writeFile(outputPath, output);
  process.stdout.write(`\x1b[32mdone\x1b[0m\n`);

  if (errors.length > 0) {
    process.stderr.write(`\x1b[33mWarnings: ${errors.join(', ')}\x1b[0m\n`);
    process.exit(1);
  }
}

if (require.main === module) {
  buildNavigation().catch((err) => {
    process.stderr.write(`\x1b[31mBuild failed: ${err.message}\x1b[0m\n`);
    process.exit(1);
  });
}

module.exports = {
  inlineIconSprites,
  rewriteCSSUrls,
  inlineFonts,
  CSS_HREF_PATTERNS,
  NAV_SELECTOR,
  FOOTER_SELECTOR,
};
