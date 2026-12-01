import MarkdownIt from 'markdown-it';
import temurinLogoUrl from '../images/temurin-logo.webp';
import { detectTopicFromUrl, fancyConsoleLog, setMetaContent } from './shared/common';

import StacksService from './stacks/StacksService';
import { githubIcon, messageAlertIcon } from './icons';

import '../css/stacks.css';
import {
  STACKS_API_BASE,
  STACKS_PATH_PREFIX,
  STACKS_PROXY_PATH,
  STACKS_SUBPAGE_PARAM_NAME,
  STACKS_SUBPAGE_PATH_PREFIX,
} from './stacks/config';
import { setDocumentContext } from './shared/context';
import { buildPage, needsRemovalDate } from './stacks/render';
import { renderOverview } from './stacks/renderOverview';
import { readStatusScript } from './stacks/releaseStatus';
import { NODE_TOOLS_PAGE_PATH, renderNodeToolsTables } from './stacks/renderNodeTools';
import { GO_TOOLS_PAGE_PATH, renderGoToolsTables } from './stacks/renderGoTools';
import { RUBY_TOOLS_PAGE_PATH, renderRubyToolsTables } from './stacks/renderRubyTools';
import { JAVA_TOOLS_PAGE_PATH, renderJavaToolsTables } from './stacks/renderJavaTools';

setDocumentContext(document, document.location.hostname);

const stacksAPIBase = STACKS_API_BASE;

const icons = { github: githubIcon, messageAlert: messageAlertIcon };

/**
 * @typedef {{
 *   content_html: string;
 *   notice_html?: string | null;
 *   platform: string;
 *   stack_flavor: string;
 *   stack_id: string;
 *   stack_name: string;
 *   summary: string;
 *   updated_at: string;
 * }} StackReportData
 * @typedef {{
 *   content_html: string;
 *   stack_flavor?: string | null;
 *   summary: string;
 *   title: string;
 *   updated_at: string;
 * }} StacksPageData
 */

const resetScripts = [];

const postprocessContent = () => {
  document.querySelectorAll('#stacks-content blockquote.book-hint').forEach((blockquote) => {
    if (blockquote.innerHTML.match(/\]\(/)) {
      const linkMatches = blockquote.innerHTML.match(/\]\(.*?\)/g);
      let innerHtml = blockquote.innerHTML;
      linkMatches.forEach((linkMatch) => {
        innerHtml = innerHtml.replace(
          linkMatch,
          linkMatch
            .toLowerCase()
            .replace(/(\s|%20)+/, '-')
            .replace(/\.md/, ''),
        );
      });
      blockquote.innerHTML = `<div>${MarkdownIt().renderInline(innerHtml)}</div>`;
    }
  });
};

// The tool overviews (Node.js, Java) are served as a plain table; show it as one table per platform with a column per version,
// with Simplified / Full tabs to switch back to the original table.
const upgradeToolTable = (renderTables) => {
  const table = document.querySelector('#stacks-content table');
  if (!table) return;
  const tables = renderTables(table.outerHTML);
  if (!tables) return;

  const views = [
    ['matrix', 'Simplified'],
    ['raw', 'Full'],
  ];
  table.insertAdjacentHTML(
    'beforebegin',
    `<div class="tool-view-toggle" role="tablist" aria-label="Table view">${views
      .map(([view, label]) => `<button type="button" role="tab" data-view="${view}">${label}</button>`)
      .join('')}</div><div class="tool-matrix">${tables}</div>`,
  );
  const matrix = table.previousElementSibling;
  const toggle = matrix.previousElementSibling;
  const show = (view) => {
    matrix.style.display = view === 'matrix' ? '' : 'none';
    table.style.display = view === 'raw' ? '' : 'none';
    toggle.querySelectorAll('button').forEach((button) => {
      button.setAttribute('aria-selected', String(button.dataset.view === view));
    });
  };
  toggle.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-view]');
    if (button) show(button.dataset.view);
  });
  // The switch above a table between views of it (Java: Standard / Temurin).
  matrix.addEventListener('click', (event) => {
    const button = event.target.closest('.tool-variant-switch button[data-variant]');
    if (!button) return;
    const container = button.closest('.tool-variants');
    container.querySelectorAll('.tool-variant-switch button').forEach((other) => {
      other.setAttribute('aria-pressed', String(other === button));
    });
    container.querySelectorAll('.tool-variant').forEach((variant) => {
      variant.hidden = variant.dataset.variant !== button.dataset.variant;
    });
  });
  show('matrix');
};

(async () => {
  const url = new URL(document.location.href);
  const pagePath = detectTopicFromUrl(url, STACKS_PATH_PREFIX, STACKS_SUBPAGE_PARAM_NAME).replace(/\/$/, '');
  const pageType = pagePath.split('/')[0];

  if (pageType === '') {
    const xcodeStackList = document.getElementById('xcode-stack-list');
    const ubuntuStackList = document.getElementById('ubuntu-stack-list');
    const awsStackList = document.getElementById('aws-stack-list');
    const announcementsList = document.getElementById('announcement-list');
    const tipsList = document.getElementById('stack-tips');

    // When the page did not come through the worker, render the lists here with the same code the worker uses.
    if (xcodeStackList.dataset.ssr !== 'true') {
      const stackService = new StacksService();
      const overview = renderOverview(await stackService.fetchStacksIndexJson());

      [
        [xcodeStackList, overview.xcode],
        [ubuntuStackList, overview.ubuntu],
        [awsStackList, overview.aws],
      ].forEach(([list, rows]) => {
        const originalContent = list.innerHTML;
        resetScripts.push(() => {
          list.innerHTML = originalContent;
        });
        // The header row stays, the placeholder rows of the template are replaced.
        list.querySelectorAll('.stack-row:not(.stack-row-header)').forEach((row) => row.remove());
        list.insertAdjacentHTML('beforeend', rows);
      });

      [
        [announcementsList, overview.announcements],
        [tipsList, overview.tips],
      ].forEach(([list, items]) => {
        const originalContent = list.innerHTML;
        resetScripts.push(() => {
          list.innerHTML = originalContent;
        });
        list.innerHTML = items;
      });

      ubuntuStackList.parentElement.querySelector('.stacks-heading-h3').innerHTML = 'Linux';
    }

    const updateHistoryButton = document.getElementById('update-history-button');
    updateHistoryButton.innerHTML = `${githubIcon} ${updateHistoryButton.textContent}`;

    const getNotifiedButton = document.getElementById('get-notified-button');
    getNotifiedButton.innerHTML = `${messageAlertIcon} ${getNotifiedButton.textContent}`;

    [
      [xcodeStackList, 'macOS', 'macos-stack-update-policy'],
      [ubuntuStackList, 'Linux', 'linux-stack-update-policy'],
    ].forEach(([list, platform, policyPage]) => {
      const container = list.parentElement;
      container.classList.add('stack-list-container');

      const notice = document.createElement('div');
      notice.innerHTML = `<blockquote class="book-hint info">
      <div>
        <strong>${platform} stack update policy</strong><br />
        Learn more about how ${platform} stacks are updated.
      </div>
      <a href="https://docs.bitrise.io/en/bitrise-platform/infrastructure/build-stacks/${policyPage}.html" target="_blank">Learn more</a>
    </blockquote>`;
      container.appendChild(notice);
      resetScripts.push(() => notice.remove());
    });
  } else if (['changelogs', 'announcements', 'tools', 'tips', 'stack_reports'].includes(pageType)) {
    if (pagePath.split('/').length < 2 || pagePath.split('/')[1] === '') {
      window.location.href = '/stacks';
    }

    const contentElement = document.getElementById('stacks-content');
    if (contentElement.dataset.ssr === 'true') {
      // The worker already rendered the page (content, title, meta tags); only the icons need the bundle.
      document.querySelectorAll('#stacks-meta [data-icon]').forEach((link) => {
        link.innerHTML = `${icons[link.dataset.icon]} ${link.textContent.trim()}`;
      });
    } else {
      const [response, indexJson] = await Promise.all([
        fetch(`${stacksAPIBase}${pagePath}/index.json`),
        needsRemovalDate(pageType) ? fetch(`${stacksAPIBase}index.json`).then((res) => res.json()) : null,
      ]);
      /** @type {StackReportData | StacksPageData} */
      const data = await response.json();
      const view = buildPage(pagePath, data, indexJson, icons);

      document.title = view.title;
      document.querySelector("link[rel='canonical']").setAttribute('href', view.canonical);
      if (view.description) setMetaContent({ name: 'description' }, view.description);
      setMetaContent({ property: 'og:title' }, view.title);
      if (view.description) setMetaContent({ property: 'og:description' }, view.description);
      setMetaContent({ property: 'twitter:title' }, view.title);
      if (view.description) setMetaContent({ property: 'twitter:description' }, view.description);

      document.getElementById('stacks-title').innerHTML = view.titleHtml;
      document.getElementById('stacks-title').style.textWrap = 'balance';
      document.getElementById('stacks-meta').innerHTML = view.metaHtml;
      contentElement.innerHTML = view.contentHtml;
    }
    postprocessContent();
    // The release phases (LTS, EOL, ...) of the Node.js, Java, Ruby and Go versions are embedded by the worker; without them the headings stay plain.
    if (pagePath === NODE_TOOLS_PAGE_PATH) upgradeToolTable((html) => renderNodeToolsTables(html, readStatusScript()));
    if (pagePath === GO_TOOLS_PAGE_PATH) upgradeToolTable((html) => renderGoToolsTables(html, readStatusScript()));
    if (pagePath === RUBY_TOOLS_PAGE_PATH) upgradeToolTable((html) => renderRubyToolsTables(html, readStatusScript()));
    if (pagePath === JAVA_TOOLS_PAGE_PATH)
      upgradeToolTable((html) => renderJavaToolsTables(html, temurinLogoUrl, readStatusScript()));
  } else {
    window.location.href = '/stacks';
  }

  const proxyAvailable = await fetch(STACKS_PROXY_PATH)
    .then((proxyResponse) => proxyResponse.ok)
    .catch(() => false);

  if (!proxyAvailable) {
    document.querySelectorAll(`a[href^="${STACKS_PATH_PREFIX}"]`).forEach((link) => {
      if (!link.href.match(/\.xml$/)) {
        const subPath = link.getAttribute('href').replace(new RegExp(`^.*${STACKS_PATH_PREFIX}/`), '');
        link.href = `${STACKS_SUBPAGE_PATH_PREFIX}?${STACKS_SUBPAGE_PARAM_NAME}=${subPath}`;
      }
    });
  }

  fancyConsoleLog('Bitrise.io Stacks');
})();

if (import.meta.webpackHot) {
  import.meta.webpackHot.dispose(() => {
    resetScripts.forEach((resetScript) => {
      resetScript();
    });
  });
  import.meta.webpackHot.accept();
}
