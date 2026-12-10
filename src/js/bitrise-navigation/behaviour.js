// ---------------------------------------------------------------------------
// Behaviour — CSS-first approach
//
// The site's nav CSS handles ALL animations and visibility via the `w--open` class
// (grid-template-rows transitions, clip paths, :has() selectors). This JS only toggles
// that class and the matching aria-expanded attributes, mirroring the script the page
// itself runs for its own nav. Selectors are scoped to the shadow root, and document
// level listeners use composedPath() because events from inside a shadow root are
// retargeted to the host.
// ---------------------------------------------------------------------------

const DESKTOP_MQ = '(min-width: 1116px)';
const DROPDOWN = '.nav_dropdown_component';

// ---------------------------------------------------------------------------
// Dropdowns
// ---------------------------------------------------------------------------

/**
 * The toggle button and the panel of a dropdown. Direct children only, since panels can nest links.
 * @param {Element} dropdown - A .nav_dropdown_component element
 * @returns {{ toggle: Element|null, panel: Element|null }}
 */
function parts(dropdown) {
  return {
    toggle: dropdown.querySelector(':scope > .nav_links_link'),
    panel: dropdown.querySelector(':scope > .nav_dropdown_mega_wrap'),
  };
}

/**
 * @param {Element} dropdown
 * @returns {boolean}
 */
function isOpen(dropdown) {
  return parts(dropdown).panel?.classList.contains('w--open') ?? false;
}

/**
 * Bind hover, click, keyboard and outside-click handling on all dropdowns.
 * @param {ShadowRoot} root
 * @returns {() => void} cleanup function
 */
function bindDropdowns(root) {
  const ac = new AbortController();
  const { signal } = ac;
  const dropdowns = [...root.querySelectorAll(DROPDOWN)];
  const mql = window.matchMedia(DESKTOP_MQ);
  const closeTimers = new Map();

  const leaveTimers = new Map();

  /**
   * Switch animation timing, from the same custom properties the site's CSS uses (defined on :root, i.e. the host).
   * @returns {{ duration: number, easing: string }}
   */
  function switchTiming() {
    const style = getComputedStyle(root.host);
    const raw = style.getPropertyValue('--nav--switch-duration').trim();
    const duration = parseFloat(raw) * (/\ds$/.test(raw) ? 1000 : 1);
    return {
      duration: duration > 0 ? duration : 420,
      easing: style.getPropertyValue('--nav--switch-ease').trim() || 'ease-out',
    };
  }

  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const content = (dropdown) => parts(dropdown).panel?.querySelector('.navdropdown_mega-wrapper');

  /** @param {Element} dropdown */
  function clearLeaving(dropdown) {
    clearTimeout(leaveTimers.get(dropdown));
    parts(dropdown).panel?.classList.remove('is-leaving');
  }

  /**
   * Slide the panel that is being left out in `direction` while the new one slides in.
   * @param {Element} dropdown
   * @param {'left'|'right'} direction
   */
  function startLeaving(dropdown, direction) {
    const { panel } = parts(dropdown);
    if (!panel) return;
    clearLeaving(dropdown);
    panel.getBoundingClientRect(); // force a reflow to restart the transition
    panel.dataset.to = direction;
    panel.classList.add('is-leaving');
    leaveTimers.set(
      dropdown,
      window.setTimeout(() => clearLeaving(dropdown), switchTiming().duration),
    );
  }

  /**
   * Animate the content box from the previous dropdown's height to this one's.
   * @param {Element|null|undefined} box
   * @param {number} fromHeight
   */
  function morphHeight(box, fromHeight) {
    if (!box || !box.animate) return;
    box.getAnimations().forEach((a) => a.cancel());
    const toHeight = box.getBoundingClientRect().height;
    if (Math.abs(toHeight - fromHeight) < 1) return;
    box.classList.add('is-morphing');
    const animation = box.animate({ height: [`${fromHeight}px`, `${toHeight}px`] }, switchTiming());
    const done = () => {
      if (!box.getAnimations().length) box.classList.remove('is-morphing');
    };
    animation.onfinish = done;
    animation.oncancel = done;
  }

  /**
   * @param {Element} dropdown
   * @param {boolean} isOpening
   * @param {boolean} [switching] - another dropdown was open, so skip the open animation
   */
  function setOpen(dropdown, isOpening, switching = false) {
    const { toggle, panel } = parts(dropdown);
    if (!toggle || !panel) return;
    clearTimeout(closeTimers.get(dropdown));
    if (isOpening || switching) {
      panel.classList.toggle('is-switching', switching);
    } else {
      panel.classList.remove('is-switching');
    }
    if (isOpening) clearLeaving(dropdown);
    toggle.setAttribute('aria-expanded', String(isOpening));
    toggle.classList.toggle('w--open', isOpening);
    panel.classList.toggle('w--open', isOpening);
  }

  /** @param {Element} dropdown */
  function open(dropdown) {
    clearTimeout(closeTimers.get(dropdown));
    if (isOpen(dropdown)) return;
    const previous = dropdowns.find((d) => d !== dropdown && isOpen(d));
    const animate = !!previous && mql.matches && !reducedMotion();
    const fromHeight = animate ? content(previous)?.getBoundingClientRect().height : undefined;
    const from = animate && dropdowns.indexOf(previous) < dropdowns.indexOf(dropdown) ? 'right' : 'left';

    dropdowns.forEach((d) => d !== dropdown && isOpen(d) && setOpen(d, false, true));
    if (animate) startLeaving(previous, from === 'right' ? 'left' : 'right');
    if (animate) parts(dropdown).panel.dataset.from = from;
    else delete parts(dropdown).panel?.dataset.from;
    setOpen(dropdown, true, !!previous);
    if (fromHeight) morphHeight(content(dropdown), fromHeight);
  }

  const closeAll = () => dropdowns.forEach((d) => isOpen(d) && setOpen(d, false));

  dropdowns.forEach((dropdown) => {
    const { toggle, panel } = parts(dropdown);
    if (!toggle || !panel) return;
    const delay = Number(dropdown.dataset.delay ?? 0);
    let hovering = false;
    setOpen(dropdown, false);

    if (dropdown.dataset.hover === 'true') {
      dropdown.addEventListener(
        'pointerenter',
        (e) => {
          if (e.pointerType !== 'mouse') return;
          hovering = true;
          if (mql.matches) open(dropdown);
        },
        { signal },
      );
      dropdown.addEventListener(
        'pointerleave',
        (e) => {
          if (e.pointerType !== 'mouse') return;
          hovering = false;
          if (mql.matches && isOpen(dropdown)) {
            clearTimeout(closeTimers.get(dropdown));
            closeTimers.set(
              dropdown,
              window.setTimeout(() => setOpen(dropdown, false), delay),
            );
          }
        },
        { signal },
      );
    }

    toggle.addEventListener(
      'click',
      () => {
        if (isOpen(dropdown) && !(hovering && mql.matches)) setOpen(dropdown, false);
        else open(dropdown);
      },
      { signal },
    );

    toggle.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        if (isOpen(dropdown)) setOpen(dropdown, false);
        else open(dropdown);
      },
      { signal },
    );

    dropdown.addEventListener(
      'focusout',
      (e) => {
        if (mql.matches && !dropdown.contains(e.relatedTarget)) setOpen(dropdown, false);
      },
      { signal },
    );
  });

  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape') return;
      const openDropdown = dropdowns.find(isOpen);
      if (!openDropdown) return;
      closeAll();
      if (openDropdown.contains(root.activeElement)) parts(openDropdown).toggle?.focus();
    },
    { signal },
  );

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!mql.matches) return;
      const inside = e.composedPath().some((node) => node instanceof Element && node.matches?.(DROPDOWN));
      if (!inside) closeAll();
    },
    { signal },
  );

  return () => {
    ac.abort();
    closeTimers.forEach(clearTimeout);
    leaveTimers.forEach(clearTimeout);
    closeAll();
    dropdowns.forEach(clearLeaving);
  };
}

// ---------------------------------------------------------------------------
// Mobile menu
// ---------------------------------------------------------------------------

/**
 * Bind the mobile hamburger button. CSS animates the menu and the hamburger lines from the `w--open` class;
 * JS toggles the class and locks page scroll (the site does that with a body:has() rule, which cannot reach
 * the document body from inside a shadow root).
 * @param {ShadowRoot} root
 * @returns {() => void} cleanup function
 */
function bindMobileMenu(root) {
  const button = root.querySelector('.nav_btn_wrap');
  const menu = root.querySelector('.nav_menu_wrap');
  if (!button || !menu) return () => {};

  const ac = new AbortController();

  /** @param {boolean} open */
  function setMenuOpen(open) {
    button.classList.toggle('w--open', open);
    button.setAttribute('aria-expanded', String(open));
    menu.classList.toggle('w--open', open);
    document.body.style.overflow = open ? 'hidden' : '';
  }

  button.addEventListener('click', () => setMenuOpen(!button.classList.contains('w--open')), {
    signal: ac.signal,
  });

  return () => {
    ac.abort();
    setMenuOpen(false);
  };
}

// ---------------------------------------------------------------------------
// Smart scroll (hide on scroll-down, reveal on scroll-up)
// ---------------------------------------------------------------------------

/**
 * Bind a scroll listener that hides the host on scroll-down and reveals it
 * on scroll-up.  Returns a cleanup function.
 * @param {HTMLElement} host - The <bitrise-navigation> custom element.
 * @returns {() => void}
 */
export function bindSmartScroll(host) {
  let lastScrollY = window.scrollY;
  let hidden = false;
  const THRESHOLD = 5; // px of delta before toggling

  /** Scroll handler — compares delta to threshold and toggles visibility. */
  function onScroll() {
    const currentY = window.scrollY;
    const delta = currentY - lastScrollY;

    if (delta > THRESHOLD && currentY > host.offsetHeight && !hidden) {
      host.style.transform = 'translateY(-100%)';
      hidden = true;
    } else if (delta < -THRESHOLD && hidden) {
      host.style.transform = '';
      hidden = false;
    }

    lastScrollY = currentY;
  }

  window.addEventListener('scroll', onScroll, { passive: true });

  return () => {
    window.removeEventListener('scroll', onScroll);
    host.style.transform = '';
  };
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

/**
 * Wire up dropdown and mobile-menu interactions inside the shadow root.
 * Returns a cleanup function that removes all listeners and restores state.
 * @param {ShadowRoot} root
 * @returns {() => void}
 */
export function bindNavBehaviour(root) {
  const cleanupDropdowns = bindDropdowns(root);
  const cleanupMobile = bindMobileMenu(root);

  return () => {
    cleanupDropdowns();
    cleanupMobile();
  };
}
