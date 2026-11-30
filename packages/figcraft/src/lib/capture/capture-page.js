// Runs in the browser (added with page.addScriptTag next to serialize-dom.js). The page-side steps of the capture:
// settling, freezing animations, marking the drawn root, measuring router outlets, the screen box CSS helpers and
// the final serialisation of the demo wrap. A plain script (not compiled with the package) so that nothing in it
// depends on helpers of the TypeScript build; capture.ts calls it as `window.__fcPage.<name>(...args)`.
(() => {
  /** Waits for fonts and two animation frames. */
  async function settle() {
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }

  /** Waits until the showcase stops adding or removing content (data loaded after a delay), at most 3 s. */
  function quiet(marker) {
    return new Promise((resolve) => {
      const root = document.querySelector(marker);
      if (!root) return resolve();
      let timer;
      const done = () => {
        observer.disconnect();
        clearTimeout(cap);
        resolve();
      };
      const observer = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(done, 400);
      });
      observer.observe(root, { childList: true, subtree: true, characterData: true });
      timer = setTimeout(done, 400);
      const cap = setTimeout(done, 3000);
    });
  }

  async function setScheme(scheme) {
    // Switch at once: transitions would leave the screenshot halfway between the two schemes.
    const style = document.createElement('style');
    style.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
    document.head.appendChild(style);
    document.documentElement.style.colorScheme = scheme;
    await settle();
  }

  /** Whether an overlay pane with content is open (cdk overlay container, or a popover next to its trigger). */
  function overlayOpen() {
    return [
      ...document.querySelectorAll('.cdk-overlay-container .cdk-overlay-pane, .demo-wrap :popover-open > .cdk-overlay-pane'),
    ].some((p) => p.childElementCount && p.getBoundingClientRect().height > 0);
  }

  /** Whether every finite animation has ended. */
  function animationsAtRest() {
    return document
      .getAnimations()
      .every((a) => a.playState !== 'running' || (a.effect && a.effect.getComputedTiming().iterations === Infinity));
  }

  /**
   * Draws every animation at rest. A finite one (a dialog or sheet sliding in, a fade) is played to its end, so
   * what it leaves in place (`fill: forwards`) stays; a looping one (`animate-pulse` on a loading skeleton, a
   * spinner) is stopped at its start.
   */
  async function freezeAnimations() {
    for (const a of document.getAnimations()) {
      try {
        const t = a.effect && a.effect.getComputedTiming && a.effect.getComputedTiming();
        if (t && Number.isFinite(t.endTime)) a.finish();
        else {
          a.pause();
          a.currentTime = 0;
        }
      } catch {
        // an animation that cannot be finished or seeked: left as it is
      }
    }
    await settle();
  }

  /** Resolves when the frame's document has loaded (at most 3 s). */
  function frameReady(f) {
    return new Promise((resolve) => {
      if (f.contentDocument && f.contentDocument.readyState === 'complete') return resolve();
      f.addEventListener('load', () => resolve(), { once: true });
      setTimeout(resolve, 3000);
    });
  }

  /** Places an <img> of the same box (showing `src`) where the frame is and hides the frame. */
  function frameToImage(f, src) {
    const img = document.createElement('img');
    img.src = src;
    img.className = f.className;
    img.setAttribute('data-fc-iframe', '');
    const r = f.getBoundingClientRect();
    img.style.cssText = `display:block;width:${r.width}px;height:${r.height}px;object-fit:fill`;
    f.parentNode.insertBefore(img, f);
    f.style.setProperty('display', 'none', 'important');
  }

  /**
   * Marks the element the capture draws (the component's host, unwrapped from its demo page the way the serializer
   * does) with `data-fc-root`, so screen CSS and outlet measurement can find it.
   */
  function markRoot(sel) {
    const wrap = document.querySelector('.demo-wrap');
    const kids = [...wrap.children].flatMap((r) => (r.tagName === 'NG-COMPONENT' ? [...r.children] : [r]));
    // A component without a selector renders as <ng-component>: that host is the root, not its first child.
    let root = sel ? kids[0] : wrap.children[0];
    if (sel) {
      for (const r of kids) {
        try {
          if (r.matches(sel)) root = r;
          else {
            const hits = r.querySelectorAll(sel);
            if (hits.length === 1) root = hits[0];
          }
        } catch {
          // an attribute selector the browser cannot parse: keep the page
        }
      }
    }
    document.querySelectorAll('[data-fc-root]').forEach((e) => e.removeAttribute('data-fc-root'));
    if (root) root.setAttribute('data-fc-root', '');
  }

  /** An Angular host is `display: inline` unless the component styles it; only then it becomes a block. */
  function blockRoot() {
    const root = document.querySelector('[data-fc-root]');
    if (root && /^(inline|contents)$/.test(getComputedStyle(root).display)) root.style.setProperty('display', 'block', 'important');
  }

  /** An invisible block of the next level's height after the `<router-outlet>`, so the layout flows around it. */
  function addPlaceholder(height) {
    const o = document.querySelector('[data-fc-root] router-outlet');
    if (!o) return;
    const d = document.createElement('div');
    d.setAttribute('data-fc-placeholder', '');
    d.style.cssText = `display:block;width:100%;height:${height}px;flex:none;visibility:hidden`;
    o.after(d);
  }

  /** A view starts at the box's height; when its content is taller it grows with it (a page that scrolls). */
  function growRoot() {
    const root = document.querySelector('[data-fc-root]');
    if (root && root.scrollHeight > root.clientHeight + 1) {
      const h = root.style.getPropertyValue('height') || getComputedStyle(root).height;
      root.style.setProperty('height', 'auto', 'important');
      root.style.setProperty('min-height', h, 'important');
    }
  }

  /** The lowest edge of the drawn root and of everything in it. */
  function contentBottom() {
    const root = document.querySelector('[data-fc-root]');
    if (!root) return 0;
    let b = root.getBoundingClientRect().bottom;
    for (const el of root.querySelectorAll('*')) b = Math.max(b, el.getBoundingClientRect().bottom);
    return b;
  }

  /** A bottom sheet's enter animation does not start in the headless capture: its end state is `transform: none`. */
  function showSheets() {
    document.querySelectorAll('mat-bottom-sheet-container').forEach((e) => e.style.setProperty('transform', 'none', 'important'));
  }

  /** How far the content of the demo wrap sticks out of the window. */
  function extent() {
    let left = 0,
      top = 0,
      right = 0,
      bottom = 0;
    for (const e of document.querySelectorAll('.demo-wrap *')) {
      const r = e.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) {
        left = Math.min(left, r.left);
        top = Math.min(top, r.top);
        right = Math.max(right, r.right);
        bottom = Math.max(bottom, r.bottom);
      }
    }
    return { left, top, right, bottom };
  }

  /**
   * The boxes a `<router-outlet>` in the drawn element would render into, in page coordinates: the routed
   * component is the outlet's next sibling, so it gets the parent's content width, starting where the outlet sits,
   * down to the parent's content bottom. An outlet whose parent has no box of its own (the root's inline host) gets
   * the root's box.
   */
  function measureOutlets() {
    const root = document.querySelector('[data-fc-root]');
    if (!root) return [];
    // Whether the routed content scrolls inside the component (a scroll container between the outlet and the
    // component's root, as the layout's sheet body), or the page scrolls it.
    const scroller = (o) => {
      for (let e = o.parentElement; e && e !== root.parentElement; e = e.parentElement) {
        if (/^(auto|scroll)$/.test(getComputedStyle(e).overflowY)) return e;
      }
      return null;
    };
    const box = (o) => {
      const ph = o.nextElementSibling;
      if (ph && ph.hasAttribute('data-fc-placeholder')) {
        const b = ph.getBoundingClientRect();
        // Content taller than its scroll container: the outlet is the part of it the container shows.
        const sc = scroller(o) && scroller(o).getBoundingClientRect();
        return {
          x: b.left + window.scrollX,
          y: b.top + window.scrollY,
          width: b.width,
          height: sc ? Math.max(0, Math.min(b.bottom, sc.bottom) - b.top) : b.height,
        };
      }
      let p = o.parentElement;
      let r = p.getBoundingClientRect();
      if (r.width < 2) {
        p = root;
        r = root.getBoundingClientRect();
      }
      const cs = getComputedStyle(p);
      const n = (v) => parseFloat(v) || 0;
      const left = r.left + n(cs.borderLeftWidth) + n(cs.paddingLeft);
      const right = r.right - n(cs.borderRightWidth) - n(cs.paddingRight);
      const bottom = r.bottom - n(cs.borderBottomWidth) - n(cs.paddingBottom);
      const contentTop = r.top + n(cs.borderTopWidth) + n(cs.paddingTop);
      const top = p === root ? contentTop : Math.max(contentTop, o.getBoundingClientRect().top);
      return {
        x: left + window.scrollX,
        y: top + window.scrollY,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top),
      };
    };
    return [...root.querySelectorAll('router-outlet')].map((o) => Object.assign({}, box(o), { scroll: !!scroller(o) }));
  }

  /**
   * kit: marks the parts of a composable variant for the serializer: the root (`data-fc-root`), and inside it the
   * elements of every text property (`data-fc-text`, `data-fc-placeholder` for an input's placeholder), optional
   * part (`data-fc-bool`), slot (`data-fc-slot`) and forced auto layout (`data-fc-layout`), found with the
   * selectors of compose.json. Returns what is missing: a selector that matches nothing (the set would silently
   * lose a property), or variant selectors that don't give the variant's own property values.
   */
  function markCompose(spec, setName, inOverlay, props) {
    const scope = inOverlay ? document : document.querySelector('.demo-wrap');
    const root = scope.querySelector(spec.root || setName);
    if (!root) return [`root ${spec.root || setName}`];
    root.dataset.fcRoot = '';
    const find = (sel) => (sel === ':scope' ? [root] : [...root.querySelectorAll(sel)]);
    const miss = [];
    const mark = (kind, map, value) => {
      for (const [name, sel] of Object.entries(map || {})) {
        const els = find(sel);
        if (!els.length) miss.push(`nothing matches ${kind} ${name} (${sel})`);
        for (const el of els) el.dataset[kind] = value(name, sel);
      }
    };
    mark('fcText', spec.text, (n) => n);
    mark('fcPlaceholder', spec.placeholder, (n) => n);
    mark('fcBool', spec.boolean, (n) => n);
    mark('fcSlot', spec.slots, (n) => n);
    for (const [sel, opt] of Object.entries(spec.layout || {})) for (const el of find(sel)) el.dataset.fcLayout = JSON.stringify(opt);
    for (const [name, v] of Object.entries(spec.variants || {})) {
      const hit = Object.entries(v.values).find(([, sel]) => root.matches(sel));
      const got = hit ? hit[0] : v.default;
      if (got !== props[name]) miss.push(`variant ${name}: the DOM gives ${got}, the variant says ${props[name]}`);
    }
    return miss;
  }

  /**
   * Serializes what the capture draws. `overlayScreen`: the whole overlay container (backdrop and panel) at the
   * window's size. `composeRoot`: the marked root of a composable variant alone. Else the demo wrap's content plus
   * the overlay panes the component opened.
   */
  function serializeDemo(overlayOnly, selector, overlayScreen, composeRoot) {
    if (overlayScreen) {
      // A dialog, sheet or menu sits in the overlay container; a select's panel is a popover next to its
      // trigger (`:popover-open`), in the page.
      const roots = [
        ...document.querySelectorAll(
          '.cdk-overlay-container .cdk-overlay-backdrop, .cdk-overlay-container .cdk-overlay-pane, :popover-open > .cdk-overlay-backdrop, :popover-open > .cdk-overlay-pane',
        ),
      ].filter((e) => !e.matches('.cdk-overlay-pane') || (e.childElementCount && !e.querySelector('mat-tooltip-component')));
      const tree = window.__fcSerialize(roots);
      // The layer is the whole window: a menu's backdrop is transparent and draws nothing, so the panel keeps its
      // place under its trigger only when the root is the window, not the panel's own box.
      if (tree.box) {
        for (const ch of tree.children) {
          ch.x += tree.box.x;
          ch.y += tree.box.y;
        }
      }
      tree.width = window.innerWidth;
      tree.height = window.innerHeight;
      const box = { x: 0, y: 0, width: tree.width, height: tree.height };
      delete tree.box;
      // A dialog or sheet is placed in the window (a global position strategy), not next to its trigger.
      const global = !!document.querySelector('.cdk-global-overlay-wrapper > .cdk-overlay-pane:not(:empty)');
      return { tree, box, hasOverlay: true, global };
    }
    // kit: a composable variant is its root alone (a card, a dialog surface, one menu item of an open menu).
    if (composeRoot) {
      const tree = window.__fcSerialize([document.querySelector('[data-fc-root]')]);
      const box = tree.box;
      delete tree.box;
      return { tree, box, hasOverlay: false };
    }
    const wrap = document.querySelector('.demo-wrap');
    // A demo page (renderPage) wraps the component in a page component of its own. When the page shows the
    // component exactly once, that host is the root, so the design draws the component, not the page.
    // Only a component host is unwrapped (`ui-card`). A directive (`input[matInput]`, `[confirm]`) is drawn with the
    // host it sits in: a mat-form-field with its label is part of what the directive looks like.
    const componentLike = !!selector && /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/.test(selector.split(',')[0].trim());
    const unwrap = (r) => {
      if (!selector || !componentLike) return [r];
      let hits = [];
      try {
        if (r.matches(selector)) return [r];
        hits = [...r.querySelectorAll(selector)];
      } catch {
        return [r];
      }
      return hits.length === 1 ? hits : [r];
    };
    const ngRoots = [...wrap.children].flatMap((r) => (r.tagName === 'NG-COMPONENT' ? [...r.children] : [r]));
    const roots = overlayOnly ? [] : ngRoots.flatMap(unwrap);
    const panes = [...document.querySelectorAll('.cdk-overlay-container .cdk-overlay-pane, .demo-wrap :popover-open > .cdk-overlay-pane')].filter(
      (p) => p.childElementCount,
    );
    const tree = window.__fcSerialize([...roots, ...panes]);
    // An overlay the component opened on its own (a coachmark) lies over the whole window, above what a layout's
    // outlet shows: pinned like a fixed layer, so the build hoists it above the routed view. The serializer may
    // draw a pane as its only child: every element inside a pane counts.
    const paneIds = new Set(
      panes
        .flatMap((p) => [p, ...p.querySelectorAll('*')])
        .map((e) => e.dataset.fcId)
        .filter(Boolean),
    );
    const pin = (n) => {
      if (paneIds.has(n.fcId)) n.fixed = true;
      else (n.children || []).forEach(pin);
    };
    if (roots.length) (tree.children || []).forEach(pin);
    const box = tree.box;
    delete tree.box;
    return { tree, box, hasOverlay: panes.length > 0 };
  }

  /** The box of the drawn root, for a screen layer that paints nothing of its own. */
  function rootBox() {
    const b = document.querySelector('[data-fc-root]');
    const r = b && b.getBoundingClientRect();
    return r && { x: r.left, y: r.top, width: r.width, height: r.height };
  }

  window.__fcPage = {
    settle,
    quiet,
    setScheme,
    overlayOpen,
    animationsAtRest,
    freezeAnimations,
    frameReady,
    frameToImage,
    markRoot,
    blockRoot,
    addPlaceholder,
    growRoot,
    contentBottom,
    showSheets,
    extent,
    measureOutlets,
    markCompose,
    serializeDemo,
    rootBox,
  };
})();
