// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { bindNavBehaviour } from '../../../src/js/bitrise-navigation/behaviour';

const dropdown = (name) => `
  <div class="nav_dropdown_component" data-hover="true" data-delay="200">
    <button type="button" class="nav_links_link" aria-expanded="false">${name}</button>
    <nav class="nav_dropdown_mega_wrap" aria-label="${name}"><a href="/${name}">${name}</a></nav>
  </div>`;

let host;
let root;
let cleanup;

const toggle = (name) => [...root.querySelectorAll('.nav_links_link')].find((b) => b.textContent === name);
const panel = (name) => root.querySelector(`.nav_dropdown_mega_wrap[aria-label="${name}"]`);
const isOpen = (name) => panel(name).classList.contains('w--open');

/**
 * jsdom has no PointerEvent, so build a plain event carrying the pointerType the handlers look at.
 * @param type
 * @param pointerType
 */
const pointer = (type, pointerType = 'mouse') => {
  const event = new Event(type, { bubbles: true, composed: true });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  return event;
};

/**
 *
 * @param desktop
 */
/**
 * @param {boolean} desktop - whether the desktop media query matches
 */
function setViewport(desktop) {
  vi.stubGlobal('matchMedia', (query) => ({
    matches: desktop,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
}

/**
 *
 */
function mount() {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <div class="nav_component">
      ${dropdown('Platform')}${dropdown('Solutions')}
      <button class="nav_btn_wrap" aria-expanded="false"></button>
      <nav class="nav_menu_wrap"></nav>
    </div>`;
  cleanup = bindNavBehaviour(root);
}

describe('bindNavBehaviour', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });
  afterEach(() => {
    cleanup?.();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.style.overflow = '';
  });

  describe('dropdowns', () => {
    it('opens on click and closes on a second click', () => {
      setViewport(true);
      mount();
      toggle('Platform').click();
      expect(isOpen('Platform')).toBe(true);
      expect(toggle('Platform').getAttribute('aria-expanded')).toBe('true');
      toggle('Platform').click();
      expect(isOpen('Platform')).toBe(false);
      expect(toggle('Platform').getAttribute('aria-expanded')).toBe('false');
    });

    it('opens only one dropdown at a time and marks the switch', () => {
      setViewport(true);
      mount();
      toggle('Platform').click();
      toggle('Solutions').click();
      expect(isOpen('Platform')).toBe(false);
      expect(isOpen('Solutions')).toBe(true);
      expect(panel('Solutions').classList.contains('is-switching')).toBe(true);
    });

    it('slides the old panel out and the new one in when switching on desktop, then clears the state', () => {
      vi.stubGlobal('matchMedia', (query) => ({
        matches: !query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener() {},
        removeEventListener() {},
      }));
      mount();
      toggle('Platform').click();
      toggle('Solutions').click();
      expect(panel('Platform').classList.contains('is-leaving')).toBe(true);
      expect(panel('Platform').dataset.to).toBe('left');
      expect(panel('Solutions').dataset.from).toBe('right');
      vi.advanceTimersByTime(500);
      expect(panel('Platform').classList.contains('is-leaving')).toBe(false);
    });

    it('skips the slide animation when reduced motion is preferred', () => {
      setViewport(true); // matches every query, including prefers-reduced-motion
      mount();
      toggle('Platform').click();
      toggle('Solutions').click();
      expect(panel('Platform').classList.contains('is-leaving')).toBe(false);
      expect(panel('Solutions').dataset.from).toBeUndefined();
    });

    it('closes after the configured delay when the mouse leaves on desktop', () => {
      setViewport(true);
      mount();
      const dd = toggle('Platform').parentElement;
      dd.dispatchEvent(pointer('pointerenter'));
      expect(isOpen('Platform')).toBe(true);
      dd.dispatchEvent(pointer('pointerleave'));
      vi.advanceTimersByTime(199);
      expect(isOpen('Platform')).toBe(true);
      vi.advanceTimersByTime(2);
      expect(isOpen('Platform')).toBe(false);
    });

    it('closes on Escape and on a click outside the nav, even though events are retargeted to the host', () => {
      setViewport(true);
      mount();
      toggle('Platform').click();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(isOpen('Platform')).toBe(false);

      toggle('Platform').click();
      toggle('Platform').dispatchEvent(pointer('pointerdown'));
      expect(isOpen('Platform')).toBe(true);
      document.body.dispatchEvent(pointer('pointerdown'));
      expect(isOpen('Platform')).toBe(false);
    });

    it('stops listening after cleanup', () => {
      setViewport(true);
      mount();
      toggle('Platform').click();
      cleanup();
      expect(isOpen('Platform')).toBe(false);
      toggle('Platform').click();
      expect(isOpen('Platform')).toBe(false);
    });
  });

  describe('mobile menu', () => {
    it('toggles the menu and button state and locks page scroll while open', () => {
      setViewport(false);
      mount();
      const button = root.querySelector('.nav_btn_wrap');
      const menu = root.querySelector('.nav_menu_wrap');
      button.click();
      expect(button.classList.contains('w--open')).toBe(true);
      expect(button.getAttribute('aria-expanded')).toBe('true');
      expect(menu.classList.contains('w--open')).toBe(true);
      expect(document.body.style.overflow).toBe('hidden');
      button.click();
      expect(menu.classList.contains('w--open')).toBe(false);
      expect(document.body.style.overflow).toBe('');
    });

    it('releases the scroll lock when the component is removed while the menu is open', () => {
      setViewport(false);
      mount();
      root.querySelector('.nav_btn_wrap').click();
      cleanup();
      expect(document.body.style.overflow).toBe('');
    });
  });
});
