import { describe, it, expect, vi, beforeEach } from 'vitest';
import worker from '../../../src/js/home-redirect/worker';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

const ctx = { passThroughOnException: vi.fn() };

beforeEach(() => {
  mockFetch.mockReset();
  mockFetch.mockResolvedValue(new Response('OK', { headers: { 'Content-Type': 'text/html' } }));
});

function fetch(url, { cookies = '', referrer = '' } = {}) {
  const headers = {};
  if (cookies) headers['Cookie'] = cookies;
  if (referrer) headers['Referer'] = referrer;
  return worker.fetch(new Request(url, { headers }), {}, ctx);
}

function expectNoCacheHeaders(response) {
  expect(response.headers.get('Cache-Control')).toBe('no-store, no-cache, must-revalidate, private');
  expect(response.headers.get('Vary')).toBe('Cookie, Referer');
}

describe('/ (root)', () => {
  it('passes through with no-cache headers when not logged in', async () => {
    const response = await fetch('https://bitrise.io/');
    expect(mockFetch).toHaveBeenCalled();
    expectNoCacheHeaders(response);
  });

  it('redirects to /home when logged in with a bitrise referrer', async () => {
    const response = await fetch('https://bitrise.io/', {
      cookies: 'webflow_user_redirect=1',
      referrer: 'https://bitrise.io/blog',
    });
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('https://bitrise.io/home');
    expectNoCacheHeaders(response);
  });

  it('redirects to app.bitrise.io with no-cache headers when logged in with no referrer', async () => {
    const response = await fetch('https://bitrise.io/', { cookies: 'webflow_user_redirect=1' });
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('https://app.bitrise.io/');
    expectNoCacheHeaders(response);
  });

  it('redirects to app.bitrise.io when logged in with an external referrer', async () => {
    const response = await fetch('https://bitrise.io/', {
      cookies: 'webflow_user_redirect=1',
      referrer: 'https://google.com',
    });
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('https://app.bitrise.io/');
  });
});

describe('/home', () => {
  it('fetches root from origin without cookie when logged in', async () => {
    const response = await fetch('https://bitrise.io/home', { cookies: 'webflow_user_redirect=1' });
    expect(mockFetch).toHaveBeenCalledWith('https://bitrise.io/', expect.objectContaining({ headers: expect.any(Headers) }));
    const passedHeaders = mockFetch.mock.calls[0][1].headers;
    expect(passedHeaders.get('Cookie')).toBeNull();
    expectNoCacheHeaders(response);
  });

  it('redirects to / when not logged in', async () => {
    const response = await fetch('https://bitrise.io/home');
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('https://bitrise.io/');
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('through the SITE binding (bitrise-external-pages)', () => {
  const site = { fetch: vi.fn() };
  beforeEach(() => {
    site.fetch.mockReset();
    site.fetch.mockResolvedValue(new Response('site', { headers: { 'Content-Type': 'text/html' } }));
  });
  const fetchWithSite = (url, headers = {}) => worker.fetch(new Request(url, { headers }), { SITE: site }, ctx);

  it('serves / from the binding when not logged in', async () => {
    const response = await fetchWithSite('https://bitrise.io/');
    expect(await response.text()).toBe('site');
    expect(site.fetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).not.toHaveBeenCalled();
    expectNoCacheHeaders(response);
  });

  it('serves /home from the binding without cookies when logged in', async () => {
    const response = await fetchWithSite('https://bitrise.io/home', { Cookie: 'webflow_user_redirect=1' });
    expect(await response.text()).toBe('site');
    expect(site.fetch).toHaveBeenCalledWith(
      'https://bitrise.io/',
      expect.objectContaining({ headers: expect.any(Headers) }),
    );
    expect(site.fetch.mock.calls[0][1].headers.get('Cookie')).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('still redirects logged-in visitors on / without asking the binding', async () => {
    const response = await fetchWithSite('https://bitrise.io/', { Cookie: 'webflow_user_redirect=1' });
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('https://app.bitrise.io/');
    expect(site.fetch).not.toHaveBeenCalled();
  });
});
