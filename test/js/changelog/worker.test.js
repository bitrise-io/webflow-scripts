import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const TOPIC_URL = 'https://bitrise.io/changelog/new-post/26573';
const topicJson = (categoryId) => ({
  id: 26573,
  category_id: categoryId,
  title: 'New post',
  fancy_title: 'New post',
  slug: 'new-post',
  created_at: '2026-11-30T13:35:07.772Z',
  tags: [],
  post_stream: { posts: [{ id: 1, cooked: '<p>Hello</p>' }] },
});

// Answers by URL; anything not listed is an upstream failure.
const mockUpstreams = (routes) => {
  const fetchMock = vi.fn(async (url) => {
    const key = String(url);
    const route = Object.entries(routes).find(([prefix]) => key.startsWith(prefix));
    if (!route) throw new Error(`unexpected fetch ${key}`);
    const value = typeof route[1] === 'function' ? route[1]() : route[1];
    if (value instanceof Error) throw value;
    return value;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const env = {
  CHANGELOG: { get: async () => null, getWithMetadata: async () => ({ value: null }), put: async () => {} },
};
const ctx = { waitUntil: () => {} };
// A fresh module per call: the worker keeps the parsed changelog in module state.
const call = async () => {
  vi.resetModules();
  const { default: worker } = await import('../../../src/js/changelog/worker');
  return worker.fetch(new Request(TOPIC_URL), env, ctx);
};

beforeEach(() => {
  vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const template = () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } });
const notFoundPage = () => new Response('not found');

describe('changelog worker, topic page errors', () => {
  it('404s a topic Discourse does not have, saying so', async () => {
    mockUpstreams({
      'https://bitrise.io/changelog/topic': template,
      'https://discuss.bitrise.io/': () => json({}, 404),
      'https://bitrise.io/404': notFoundPage,
    });
    const response = await call();
    expect(response.status).toBe(404);
    expect(response.headers.get('X-Proxy-404-Reason')).toBe('discourse-404');
  });

  it('sends the visitor to Discourse, not a 404, while Discourse is throttling the worker', async () => {
    mockUpstreams({
      'https://bitrise.io/changelog/topic': template,
      'https://discuss.bitrise.io/': () => json({}, 429),
    });
    const response = await call();
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('https://discuss.bitrise.io/t/new-post/26573');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Proxy-Error-Reason')).toBe('discourse-429');
  });

  it('also redirects when Discourse is down', async () => {
    mockUpstreams({
      'https://bitrise.io/changelog/topic': template,
      'https://discuss.bitrise.io/': () => json({}, 500),
    });
    const response = await call();
    expect(response.status).toBe(302);
    expect(response.headers.get('X-Proxy-Error-Reason')).toBe('discourse-unavailable-500');
  });

  it('404s a topic of another category with the category in the reason', async () => {
    mockUpstreams({
      'https://bitrise.io/changelog/topic': template,
      'https://discuss.bitrise.io/': () => json(topicJson(12)),
      'https://web-cdn.bitrise.io/changelog_categories.json': () => json({ categories: [6, 74] }),
      'https://web-cdn.bitrise.io/changelog.json': () => json({ topic_list: { topics: [] } }),
      'https://bitrise.io/404': notFoundPage,
    });
    const response = await call();
    expect(response.status).toBe(404);
    expect(response.headers.get('X-Proxy-404-Reason')).toBe('category-12');
  });

  it('answers 503 when neither the category list nor the changelog can be loaded', async () => {
    mockUpstreams({
      'https://bitrise.io/changelog/topic': template,
      'https://discuss.bitrise.io/': () => json(topicJson(74)),
      'https://web-cdn.bitrise.io/': () => new Error('down'),
    });
    const response = await call();
    expect(response.status).toBe(503);
    expect(response.headers.get('X-Proxy-Error-Reason')).toBe('changelog-unavailable');
  });

  it('does not need the generated topic list to recognise a new subcategory post', async () => {
    const fetchMock = mockUpstreams({
      'https://bitrise.io/changelog/topic': template,
      'https://discuss.bitrise.io/': () => json(topicJson(74)),
      'https://web-cdn.bitrise.io/changelog_categories.json': () => json({ categories: [6, 74] }),
      'https://web-cdn.bitrise.io/changelog.json': () => new Error('must not be needed'),
    });
    // HTMLRewriter only exists in the Workers runtime; a stand-in is enough to get through rendering.
    const rewriter = { on: () => rewriter, transform: (response) => response };
    vi.stubGlobal('HTMLRewriter', function HTMLRewriter() {
      return rewriter;
    });
    const response = await call();
    expect(response.status).toBe(200);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContain('https://web-cdn.bitrise.io/changelog.json');
  });
});
