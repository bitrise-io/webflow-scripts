/* global HTMLRewriter */
import { STACKS_API_BASE } from './config';
import StacksService from './StacksService';
import { PAGE_TYPES, buildPage, detailPageType, needsRemovalDate } from './render';
import { renderOverview } from './renderOverview';
import { renderStatusScript } from './releaseStatus';
import {
  ADOPTIUM_SUPPORT_URL,
  JAVA_TOOLS_PAGE_PATH,
  ORACLE_ROADMAP_URL,
  parseJavaReleaseStatuses,
} from './renderJavaTools';
import { NODE_RELEASES_URL, NODE_TOOLS_PAGE_PATH, parseNodeReleaseStatuses } from './renderNodeTools';
import { GO_RELEASES_URL, GO_TOOLS_PAGE_PATH, parseGoReleaseStatuses } from './renderGoTools';
import { RUBY_BRANCHES_URL, RUBY_TOOLS_PAGE_PATH, parseRubyReleaseStatuses } from './renderRubyTools';

const ORIGIN_HOST = 'bitrise.io';

// Pages of bitrise.io (the page templates, the 404 page, the paths passed on) come through the SITE service binding,
// the bitrise-external-pages Worker, when it is set: it serves the pages it has and passes the rest to Webflow. A plain
// fetch() to bitrise.io from a Worker goes to the origin (Webflow) and skips that Worker's routes.
let site = null;
const fetchOrigin = (url, init) => (site ? site.fetch(url, init) : fetch(url, init));

// The page content lives in the HTML now, so browsers and the edge must not hold on to it for long.
const PAGE_MAX_AGE_SECONDS = 300;
const UPSTREAM_CACHE_TTL_SECONDS = 300;

const setCorsHeaders = (response) => {
  response.headers.set('Access-Control-Allow-Origin', '*');
  response.headers.append('Vary', 'Origin');
  return response;
};

// The generic bitrise.io 404 page, served with a real 404 status.
const notFoundResponse = async () => {
  const response = await fetchOrigin(`https://${ORIGIN_HOST}/404`);
  return new Response(response.body, {
    status: 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
};

const fetchStacksJson = async (path) => {
  try {
    const response = await fetch(`${STACKS_API_BASE}${path}`, {
      cf: { cacheTtl: UPSTREAM_CACHE_TTL_SECONDS, cacheEverything: true },
    });
    return response.ok ? await response.json() : null;
  } catch (error) {
    return null;
  }
};

const fetchUpstreamText = async (url) => {
  try {
    const response = await fetch(url, { cf: { cacheTtl: UPSTREAM_CACHE_TTL_SECONDS, cacheEverything: true } });
    return response.ok ? await response.text() : null;
  } catch (error) {
    return null;
  }
};

// The release phases of the versions listed on the Node.js, Java, Ruby and Go overview pages, for the badges in their column
// headings. Without them the pages just have no badges.
const releaseStatusesOf = {
  [NODE_TOOLS_PAGE_PATH]: async () => {
    const html = await fetchUpstreamText(NODE_RELEASES_URL);
    return html && parseNodeReleaseStatuses(html);
  },
  [GO_TOOLS_PAGE_PATH]: async () => {
    const html = await fetchUpstreamText(GO_RELEASES_URL);
    return html && parseGoReleaseStatuses(html);
  },
  [RUBY_TOOLS_PAGE_PATH]: async () => {
    const html = await fetchUpstreamText(RUBY_BRANCHES_URL);
    return html && parseRubyReleaseStatuses(html);
  },
  [JAVA_TOOLS_PAGE_PATH]: async () => {
    const [adoptium, oracle] = await Promise.all([
      fetchUpstreamText(ADOPTIUM_SUPPORT_URL),
      fetchUpstreamText(ORACLE_ROADMAP_URL),
    ]);
    return adoptium && parseJavaReleaseStatuses(adoptium, oracle);
  },
};

const setAttr = (name, value) => ({
  element: (element) => element.setAttribute(name, value),
});

// Fills the template with the page content, so crawlers and the first paint get the real page instead of
// an empty shell that the browser script fills in later.
const renderDetailPage = (templateResponse, view) => {
  const rewriter = new HTMLRewriter()
    .on('title', { element: (element) => element.setInnerContent(view.title) })
    .on('link[rel="canonical"]', setAttr('href', view.canonical))
    .on('#stacks-title', {
      element: (element) => {
        element.setAttribute('style', 'text-wrap: balance');
        element.setInnerContent(view.titleHtml, { html: true });
      },
    })
    .on('#stacks-meta', { element: (element) => element.setInnerContent(view.metaHtml, { html: true }) })
    .on('#stacks-content', {
      element: (element) => {
        // Tells the browser script that the content is already in place.
        element.setAttribute('data-ssr', 'true');
        element.setInnerContent(view.contentHtml, { html: true });
      },
    });

  const metaTags = [
    ['name', 'description', view.description],
    ['property', 'og:title', view.title],
    ['property', 'og:description', view.description],
    ['name', 'twitter:title', view.title],
    ['name', 'twitter:description', view.description],
  ];
  metaTags.forEach(([key, value, content]) => {
    if (content) rewriter.on(`meta[${key}="${value}"]`, setAttr('content', content));
  });

  const response = new Response(rewriter.transform(templateResponse).body, templateResponse);
  response.headers.delete('Content-Length');
  response.headers.set('Cache-Control', `public, max-age=${PAGE_MAX_AGE_SECONDS}`);
  return response;
};

// Fills the lists of the overview page, replacing the placeholder rows of the Webflow template.
const renderOverviewPage = (templateResponse, indexJson) => {
  const overview = renderOverview(new StacksService().parseStacksIndexJson(indexJson));
  let headingIndex = 0;

  const rewriter = new HTMLRewriter()
    // The second section heading is "Ubuntu" in the template, the page calls it "Linux".
    .on('h3.stacks-heading-h3', {
      element: (element) => {
        headingIndex += 1;
        if (headingIndex === 2) element.setInnerContent('Linux');
      },
    })
    .on('#announcement-list', { element: (element) => element.setInnerContent(overview.announcements, { html: true }) })
    .on('#stack-tips', { element: (element) => element.setInnerContent(overview.tips, { html: true }) });

  // Header rows stay; the template rows are removed and the rendered ones appended.
  [
    ['#xcode-stack-list', overview.xcode],
    ['#ubuntu-stack-list', overview.ubuntu],
    ['#aws-stack-list', overview.aws],
  ].forEach(([selector, rows]) => {
    rewriter
      .on(`${selector} .stack-row:not(.stack-row-header)`, { element: (element) => element.remove() })
      .on(selector, {
        element: (element) => {
          // Tells the browser script that the lists are already in place.
          element.setAttribute('data-ssr', 'true');
          element.append(rows, { html: true });
        },
      });
  });

  const response = new Response(rewriter.transform(templateResponse).body, templateResponse);
  response.headers.delete('Content-Length');
  response.headers.set('Cache-Control', `public, max-age=${PAGE_MAX_AGE_SECONDS}`);
  return response;
};

const handleRequest = {
  async fetch(request, env) {
    site = (env && env.SITE) || null;
    const urlObject = new URL(request.url);

    if (urlObject.pathname.match(/^\/stacks-proxy$/)) {
      return setCorsHeaders(new Response('OK'));
    }

    urlObject.hostname = ORIGIN_HOST;
    // Already true in production; keeps `wrangler dev` (http://localhost:<port>) from fetching a bogus origin URL.
    urlObject.protocol = 'https:';
    urlObject.port = '';

    const rssMatch = urlObject.pathname.match(/^\/stacks\/(.*index\.xml)/);
    if (rssMatch) {
      const response = await fetch(`https://bitrise-io.github.io/stacks/${rssMatch[1]}`);
      const data = (await response.text())
        .replaceAll('bitrise-io.github.io/stacks/', 'bitrise.io/stacks/')
        .replaceAll('stacks.bitrise.io/', 'bitrise.io/stacks/');
      return new Response(data, {
        status: response.status,
        statusText: response.statusText,
        headers: Object.fromEntries(response.headers.entries()),
      });
    }

    // This puts access to the tool version catalog behind a consistent set of URLs
    // Additional background: https://bitrise.atlassian.net/browse/BE-2056
    const toolsMatch = urlObject.pathname.match(/^\/stacks\/tools\/v1\/(.*\.json)/);
    if (toolsMatch) {
      const sourceURL = new URL(`https://storage.googleapis.com/bitrise-cli-tool-catalog/${toolsMatch[1]}`);
      const response = await fetch(sourceURL);
      const data = response.status === 200 ? await response.text() : '';
      return setCorsHeaders(
        new Response(data, {
          status: response.status,
          statusText: response.statusText,
        }),
      );
    }

    if (urlObject.pathname.match(/^\/stacks\/.+/)) {
      const originalPath = urlObject.pathname;
      const pagePath = originalPath.replace(/^\/stacks\//, '').replace(/\/$/, '');
      const pageType = detailPageType(pagePath);
      // A detail page path with segments that are not plain names is an unknown page too.
      const [section, ...rest] = pagePath.split('/');
      if (!pageType && PAGE_TYPES.includes(section) && rest.join('/') !== '') return notFoundResponse();
      urlObject.pathname = '/stacks/subpage';

      const [response, pageData, indexJson] = await Promise.all([
        fetchOrigin(urlObject),
        pageType ? fetchStacksJson(`${pagePath}/index.json`) : null,
        pageType && needsRemovalDate(pageType) ? fetchStacksJson('index.json') : null,
      ]);

      if (pageType) {
        // A detail page whose data cannot be fetched (unknown page, GitHub Pages down) is a 404.
        const isHtml = (response.headers.get('Content-Type') || '').includes('text/html');
        if (!pageData || !response.ok || !isHtml) return notFoundResponse();
        const view = buildPage(pagePath, pageData, indexJson);
        if (releaseStatusesOf[pagePath]) {
          const statuses = await releaseStatusesOf[pagePath]();
          if (statuses && Object.keys(statuses).length > 0) view.contentHtml += renderStatusScript(statuses);
        }
        return renderDetailPage(response, view);
      }

      const data = (await response.text()).replace(
        'https://bitrise.io/stacks/subpage',
        `https://bitrise.io${originalPath}`,
      );
      return new Response(data, {
        status: response.status,
        statusText: response.statusText,
        headers: Object.fromEntries(response.headers.entries()),
      });
    }

    if (urlObject.pathname.match(/\/stacks$|stacks\/(.*)/)) {
      urlObject.pathname = '/stacks';
      const [response, indexJson] = await Promise.all([fetchOrigin(urlObject), fetchStacksJson('index.json')]);
      const isHtml = (response.headers.get('Content-Type') || '').includes('text/html');
      if (response.ok && isHtml && indexJson) return renderOverviewPage(response, indexJson);
      return response;
    }

    return await fetchOrigin(urlObject);
  },
};

// `npm run dev:stacks`: the pages still load the stacks script from production, so point the script tag at the local
// build. (wrangler dev reports the route's host in request.url, so the local origin comes from the environment.)
const pointScriptsAtLocalBuild = (localOrigin, response) =>
  new HTMLRewriter()
    .on('script[src^="https://webflow-scripts.bitrise.io/"]', {
      element: (element) =>
        element.setAttribute(
          'src',
          element.getAttribute('src').replace('https://webflow-scripts.bitrise.io', localOrigin),
        ),
    })
    .transform(response);

export default {
  async fetch(request, env, ctx) {
    const response = await handleRequest.fetch(request, env, ctx);
    if (env && env.LOCAL_SCRIPTS_ORIGIN && (response.headers.get('Content-Type') || '').includes('text/html')) {
      return pointScriptsAtLocalBuild(env.LOCAL_SCRIPTS_ORIGIN, response);
    }
    return response;
  },
};
