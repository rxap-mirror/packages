// Runs in the browser (added with page.addScriptTag). Turns a rendered ng-prism canvas into a plain
// layer tree the FigCraft builder can replay: frames for boxes, text layers for text runs, SVG markup
// for inline <svg>, image references for <img>. Coordinates are relative to the parent layer.
//
//   window.__fcSerialize(roots: Element[]) -> {width, height, children: Layer[]}
//   window.__fcColors() -> {[fcId]: {fill?, stroke?: [t,r,b,l], text?, svg?: string[]}} (for the dark pass)
//   window.__fcTokens() -> {colors: {name: rgba}, type: {...}, shape: {...}, elevation: {...}}
(() => {
  const EPS = 1;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx2d = canvas.getContext('2d', { willReadFrequently: true });
  const colorCache = new Map();

  /** Any CSS colour -> {r,g,b,a} in 0..255 / 0..1, exact to 8 bit (the canvas does the parsing). */
  function parseColor(css) {
    if (!css || css === 'transparent' || css === 'none') return null;
    if (colorCache.has(css)) return colorCache.get(css);
    let out = null;
    const m =
      /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(css);
    const srgb =
      /^color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([\d.e]+))?\)$/.exec(
        css,
      );
    if (m) {
      out = {
        r: Math.round(+m[1]),
        g: Math.round(+m[2]),
        b: Math.round(+m[3]),
        a: m[4] === undefined ? 1 : +m[4],
      };
    } else if (srgb) {
      const ch = (v) => Math.round(Math.max(0, Math.min(1, +v)) * 255);
      out = {
        r: ch(srgb[1]),
        g: ch(srgb[2]),
        b: ch(srgb[3]),
        a: srgb[4] === undefined ? 1 : +(+srgb[4]).toFixed(3),
      };
    } else {
      ctx2d.clearRect(0, 0, 1, 1);
      ctx2d.fillStyle = '#000';
      ctx2d.fillStyle = css;
      ctx2d.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx2d.getImageData(0, 0, 1, 1).data;
      out = a
        ? {
            r: Math.round((r * 255) / a),
            g: Math.round((g * 255) / a),
            b: Math.round((b * 255) / a),
            a: +(a / 255).toFixed(3),
          }
        : null;
      if (out) for (const k of ['r', 'g', 'b']) out[k] = Math.min(255, out[k]);
    }
    if (out && out.a === 0) out = null;
    colorCache.set(css, out);
    return out;
  }

  const px = (v) =>
    v === '' || v === 'auto' || v === 'normal' || v === 'none'
      ? null
      : parseFloat(v);
  /** The total CSS scale of an element (ancestors' transforms included): rendered box / layout box. */
  function scaleOf(el, r) {
    if (!(el instanceof HTMLElement) || !el.offsetWidth || !el.offsetHeight)
      return 1;
    const sx = r.width / el.offsetWidth,
      sy = r.height / el.offsetHeight;
    return Math.abs(sx - sy) < 0.02 && Math.abs(sx - 1) > 0.01 ? sx : 1;
  }
  const round = (v) => Math.round(v * 100) / 100;

  function shadows(css) {
    if (!css || css === 'none') return [];
    // Split on commas outside parentheses.
    const parts = [];
    let depth = 0,
      cur = '';
    for (const ch of css) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && !depth) {
        parts.push(cur);
        cur = '';
      } else cur += ch;
    }
    parts.push(cur);
    return parts
      .map((p) => {
        const inset = /\binset\b/.test(p);
        const colorMatch =
          /(rgba?\([^)]*\)|#[0-9a-f]{3,8}|color\([^)]*\)|oklch\([^)]*\)|[a-z]+(?=\s|$))/i.exec(
            p.replace(/\binset\b/, ''),
          );
        const color = parseColor(colorMatch ? colorMatch[1] : 'black');
        const nums =
          p
            .replace(colorMatch ? colorMatch[1] : '', '')
            .match(/-?[\d.]+px|\b0\b/g) || [];
        const [x = 0, y = 0, blur = 0, spread = 0] = nums.map(parseFloat);
        return color
          ? {
              type: inset ? 'innerShadow' : 'dropShadow',
              color,
              offset: [x, y],
              radius: blur,
              spread,
            }
          : null;
      })
      .filter(Boolean);
  }

  const FONT_STYLES = {
    100: 'Thin',
    200: 'ExtraLight',
    300: 'Light',
    400: 'Regular',
    500: 'Medium',
    600: 'SemiBold',
    700: 'Bold',
    800: 'ExtraBold',
    900: 'Black',
  };
  function fontStyle(cs) {
    const w = Math.round(parseFloat(cs.fontWeight) / 100) * 100;
    const base = FONT_STYLES[w] || 'Regular';
    return cs.fontStyle === 'italic'
      ? base === 'Regular'
        ? 'Italic'
        : base + ' Italic'
      : base;
  }
  const firstFamily = (cs) =>
    cs.fontFamily
      .split(',')[0]
      .trim()
      .replace(/^["']|["']$/g, '');

  function layerName(el) {
    const tag = el.tagName.toLowerCase();
    if (el.dataset.fcPseudo) return `${el.dataset.fcPseudo}`;
    const cls = [...el.classList].find(
      (c) => !/^(ng-|cdk-visually|mat-focus-indicator$)/.test(c),
    );
    return cls ? `${tag}.${cls}` : tag;
  }

  // The box properties a structural pseudo-class (`:first-child`, `:last-child`) commonly sets.
  const STRUCTURAL_PROPS = [
    'display',
    ...['top', 'right', 'bottom', 'left'].flatMap((s) => [
      `margin-${s}`,
      `padding-${s}`,
      `border-${s}-width`,
    ]),
    ...['top-left', 'top-right', 'bottom-left', 'bottom-right'].map(
      (c) => `border-${c}-radius`,
    ),
  ];
  // [span, element] of every materialized pseudo-element, kept after `__fcRestore` takes the spans out again.
  const pseudoSpans = [];

  /**
   * Pseudo-elements become real spans so they can be measured like any other box. A span is a real sibling of
   * the element's children, so `:first-child` / `:last-child` would stop matching them (a card's
   * `mat-card-content:last-child` lost its 16px bottom padding behind the card's `::after`): every child keeps
   * the box values it had before the spans went in.
   */
  function materializePseudos(root) {
    const style = document.createElement('style');
    style.dataset.fcPseudoOff = '';
    style.textContent =
      '[data-fc-p]::before,[data-fc-p]::after{content:none!important}';
    document.head.appendChild(style);
    const els = [root, ...root.querySelectorAll('*')];
    const pending = [];
    for (const el of els) {
      if (
        el instanceof SVGElement ||
        /^(INPUT|IMG|TEXTAREA|SELECT|BR|HR|IFRAME|VIDEO|CANVAS)$/.test(
          el.tagName,
        )
      )
        continue;
      const made = [];
      for (const pseudo of ['::before', '::after']) {
        const cs = getComputedStyle(el, pseudo);
        if (
          !cs.content ||
          cs.content === 'none' ||
          cs.content === 'normal' ||
          cs.display === 'none'
        )
          continue;
        if (parseFloat(cs.opacity) === 0 || cs.visibility === 'hidden')
          continue;
        const span = document.createElement('span');
        span.dataset.fcPseudo = `${layerName(el)}${pseudo}`;
        for (let i = 0; i < cs.length; i++) {
          const prop = cs[i];
          if (prop.startsWith('--') || prop === 'content') continue;
          span.style.setProperty(prop, cs.getPropertyValue(prop));
        }
        const text = /^"(.*)"$/.exec(cs.content);
        if (text)
          span.textContent = text[1].replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h) =>
            String.fromCodePoint(parseInt(h, 16)),
          );
        made.push([pseudo, span]);
      }
      if (made.length) pending.push([el, made]);
    }
    const before = new Map();
    for (const [el] of pending)
      for (const c of el.children) {
        const cs = getComputedStyle(c);
        before.set(
          c,
          STRUCTURAL_PROPS.map((p) => cs.getPropertyValue(p)),
        );
      }
    for (const [el, made] of pending) {
      el.setAttribute('data-fc-p', '');
      for (const [pseudo, span] of made) {
        pseudo === '::before' ? el.prepend(span) : el.append(span);
        pseudoSpans.push([span, el]);
      }
    }
    for (const [c, values] of before) {
      const cs = getComputedStyle(c);
      STRUCTURAL_PROPS.forEach((p, i) => {
        if (cs.getPropertyValue(p) !== values[i])
          c.style.setProperty(p, values[i], 'important');
      });
    }
  }

  let nextId = 1;
  const SKIP_TAGS = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|LINK|META)$/;

  function visibleBox(r) {
    return r.width > 0.01 && r.height > 0.01;
  }

  /**
   * Form controls Chrome draws itself (appearance auto, UA border untouched): their computed 2px outset/inset
   * border isn't what shows. Chrome draws 1px, rounded, and a button's border grey (buttonborder computes to
   * black/white). Measured on Chrome's form controls: button 3px radius, #767676 light / #6b6b6b dark border;
   * fields 2px radius, border as computed.
   */
  const NATIVE_BUTTON_BORDER = {
    light: { r: 118, g: 118, b: 118, a: 1 },
    dark: { r: 107, g: 107, b: 107, a: 1 },
  };
  function nativeControl(el, cs) {
    if (
      cs.appearance === 'none' ||
      !/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName)
    )
      return null;
    const styles = ['Top', 'Right', 'Bottom', 'Left'].map(
      (s) => cs[`border${s}Style`],
    );
    const button =
      el.tagName === 'BUTTON' || /^(button|submit|reset)$/.test(el.type);
    if (button && styles.every((x) => x === 'outset')) return 'button';
    if (
      !button &&
      el.type !== 'checkbox' &&
      el.type !== 'radio' &&
      styles.every((x) => x === 'inset')
    )
      return 'field';
    return null;
  }

  function nativeToggleSvg(el, w, h) {
    const k = Math.min(w, h) / 13;
    const on = el.checked || el.indeterminate;
    const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`;
    if (el.type === 'radio') {
      const c = `cx="${w / 2}" cy="${h / 2}"`;
      const rr = Math.min(w, h) / 2;
      return on
        ? `${open}<circle ${c} r="${rr - 0.5}" fill="#ffffff" stroke="#0075ff"/><circle ${c} r="${rr * 0.55}" fill="#0075ff"/></svg>`
        : `${open}<circle ${c} r="${rr - 0.5}" fill="#ffffff" stroke="#767676"/></svg>`;
    }
    if (!on)
      return `${open}<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="${2 * k}" fill="#ffffff" stroke="#767676"/></svg>`;
    const mark = el.indeterminate
      ? `M${3 * k} ${6.5 * k}H${10 * k}`
      : `M${2.8 * k} ${6.6 * k}L${5.4 * k} ${9.2 * k}L${10.4 * k} ${3.9 * k}`;
    return `${open}<rect width="${w}" height="${h}" rx="${2 * k}" fill="#0075ff"/><path d="${mark}" fill="none" stroke="#ffffff" stroke-width="${1.8 * k}"/></svg>`;
  }

  /**
   * A CSS triangle: a box without content area whose only visible border side is drawn as the wedge the borders
   * make (the native-select arrow of mat-form-field, menu carets). Returns a polygon layer, or null.
   */
  function cssTriangle(cs, r, paints) {
    if (!paints.border || paints.fill || paints.bgImage || paints.gradient)
      return null;
    const [bt, br, bb, bl] = ['Top', 'Right', 'Bottom', 'Left'].map(
      (s) => parseFloat(cs[`border${s}Width`]) || 0,
    );
    const W = r.width,
      H = r.height;
    if (W - bl - br > 0.5 && H - bt - bb > 0.5) return null;
    const sides = paints.border
      .map((b, i) => (b && b.c.a > 0 ? i : -1))
      .filter((i) => i >= 0);
    if (sides.length !== 1) return null;
    const side = sides[0];
    const pts = [
      [
        [0, 0],
        [W, 0],
        [W - br, bt],
        [bl, bt],
      ],
      [
        [W, 0],
        [W, H],
        [W - br, H - bb],
        [W - br, bt],
      ],
      [
        [0, H],
        [W, H],
        [W - br, H - bb],
        [bl, H - bb],
      ],
      [
        [0, 0],
        [0, H],
        [bl, H - bb],
        [bl, bt],
      ],
    ][side];
    const minX = Math.min(...pts.map((p) => p[0])),
      minY = Math.min(...pts.map((p) => p[1]));
    const points = pts
      .map(([x, y]) => [round(x - minX), round(y - minY)])
      .filter(
        (p, i, a) => a.findIndex((q) => q[0] === p[0] && q[1] === p[1]) === i,
      );
    return {
      type: 'polygon',
      side,
      color: paints.border[side].c,
      points,
      dx: minX,
      dy: minY,
      width: round(Math.max(...points.map((p) => p[0]))),
      height: round(Math.max(...points.map((p) => p[1]))),
    };
  }

  function paintsOf(el, cs) {
    const out = {};
    const native = nativeControl(el, cs);
    if (native) {
      el.dataset.fcNative = native;
      const bg = parseColor(cs.backgroundColor);
      if (bg) out.fill = bg;
      const c =
        native === 'button'
          ? NATIVE_BUTTON_BORDER.light
          : parseColor(cs.borderTopColor);
      if (c) out.border = [0, 1, 2, 3].map(() => ({ w: 1, c, dashed: false }));
      out.nativeRadius = native === 'button' ? 3 : 2;
      return out;
    }
    const bg = parseColor(cs.backgroundColor);
    if (bg) out.fill = bg;
    const sides = ['Top', 'Right', 'Bottom', 'Left'].map((s) => {
      const w = parseFloat(cs[`border${s}Width`]) || 0;
      const style = cs[`border${s}Style`];
      const c =
        w && style !== 'none' && style !== 'hidden'
          ? parseColor(cs[`border${s}Color`])
          : null;
      return c
        ? { w, c, dashed: style === 'dashed' || style === 'dotted' }
        : null;
    });
    if (sides.some(Boolean)) out.border = sides;
    const sh = shadows(cs.boxShadow);
    if (sh.length) out.effects = sh;
    // viewer: a frosted layer (`backdrop-blur-md` on a loading overlay) blurs what lies under it.
    const blur = /blur\(([\d.]+)px\)/.exec(cs.backdropFilter ?? '');
    if (blur && parseFloat(blur[1]) > 0) out.backdropBlur = parseFloat(blur[1]);
    if (cs.backgroundImage && cs.backgroundImage !== 'none') {
      // A data URL may hold quotes (escaped in the computed value): `url("data:image/svg+xml;utf8,<svg xmlns=\"…\">")`.
      const url =
        /url\("((?:[^"\\]|\\.)*)"\)/.exec(cs.backgroundImage) ??
        /url\(([^)]+)\)/.exec(cs.backgroundImage);
      if (url)
        out.bgImage = {
          src: new URL(url[1].replace(/\\(.)/g, '$1'), location.href).href,
          size: cs.backgroundSize,
          repeat: cs.backgroundRepeat,
          position: cs.backgroundPosition,
        };
      else if (/gradient/.test(cs.backgroundImage))
        out.gradient = cs.backgroundImage;
    }
    return out;
  }

  function scalePaints(p, k) {
    if (k === 1 || !p.border) return p;
    return {
      ...p,
      border: p.border.map((b) => b && { ...b, w: round(b.w * k) }),
    };
  }

  /**
   * The corners a rounded ancestor that clips (`overflow: hidden`, a mat-card) cuts off this element: a strip at the top
   * of a card takes the card's top radii. The design draws the strip inside a kit instance, whose clip does not reach
   * layers inserted into its slots, so the strip's square corners would stick out of the card.
   */
  function clippedCorners(el, r, own) {
    let a = el.parentElement;
    while (a && getComputedStyle(a).overflow === 'visible') a = a.parentElement;
    if (!a || a === document.body || a === document.documentElement) return own;
    const ar = a.getBoundingClientRect();
    const theirs = radii(getComputedStyle(a), ar.width, ar.height);
    if (!theirs) return own;
    const near = (x, y) => Math.abs(x - y) <= 1;
    const at = [
      near(r.left, ar.left) && near(r.top, ar.top),
      near(r.right, ar.right) && near(r.top, ar.top),
      near(r.right, ar.right) && near(r.bottom, ar.bottom),
      near(r.left, ar.left) && near(r.bottom, ar.bottom),
    ];
    if (!at.some((c, i) => c && theirs[i])) return own;
    const cap = Math.min(r.width, r.height) / 2;
    const out = (own ?? [0, 0, 0, 0]).map((v, i) =>
      at[i] && !v ? round(Math.min(theirs[i], cap)) : v,
    );
    return out.some(Boolean) ? out : null;
  }

  function radii(cs, w, h, k = 1) {
    const one = (v) => {
      const parts = v.split(' ');
      const val = parts[0];
      const n = val.endsWith('%')
        ? (parseFloat(val) / 100) * Math.min(w, h)
        : (parseFloat(val) || 0) * k;
      return round(Math.min(n, Math.min(w, h) / 2));
    };
    const r = [
      cs.borderTopLeftRadius,
      cs.borderTopRightRadius,
      cs.borderBottomRightRadius,
      cs.borderBottomLeftRadius,
    ].map(one);
    return r.some(Boolean) ? r : null;
  }

  /**
   * viewer: the text layers of a text node. A node that starts in the middle of a line (after an inline element:
   * `… an extracted folder <code>META-INF</code>, or a hosted archive …`) and wraps would be drawn as one block
   * from the left edge, over the line it started on: it is split into the part on its first line and a block of
   * the lines below.
   */
  function textLayers(node, parentRect, cs, owner) {
    const raw = node.textContent;
    const preserve = /^(pre|pre-wrap|break-spaces)$/.test(cs.whiteSpace);
    const start = preserve ? 0 : raw.search(/\S/);
    if (start < 0) return [];
    const end = preserve ? raw.length : raw.trimEnd().length;
    const all = document.createRange();
    all.setStart(node, start);
    all.setEnd(node, end);
    const rects = [...all.getClientRects()].filter(visibleBox);
    const box = all.getBoundingClientRect();
    if (rects.length > 1 && rects[0].left > box.left + 1) {
      const firstTop = Math.round(rects[0].top);
      const r = document.createRange();
      for (let i = start + 1; i < end; i++) {
        r.setStart(node, i);
        r.setEnd(node, i + 1);
        const c = [...r.getClientRects()].find(visibleBox);
        if (c && Math.round(c.top) > firstTop + 1) {
          return [
            textLayer(node, parentRect, cs, owner, start, i),
            textLayer(node, parentRect, cs, owner, i, end),
          ].filter(Boolean);
        }
      }
    }
    const t = textLayer(node, parentRect, cs, owner, start, end);
    return t ? [t] : [];
  }

  /**
   * viewer: a paragraph of text and inline elements that only style text (`Logging in is <b>optional</b>: …`,
   * `… containing <code>META-INF</code>, or …`) is one text layer with styled ranges. As separate layers at the
   * browser's positions, the plain runs wrap again in FigCraft's metrics and slide under the styled ones.
   * Returns null where an inline element has a box of its own (a background, border or padding), an element
   * child, or is not inline: those stay layers.
   */
  function richText(el, r, cs) {
    const nodes = [...el.childNodes];
    const elements = nodes.filter((n) => n.nodeType === Node.ELEMENT_NODE);
    if (!elements.length) return null;
    if (
      !nodes.some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim())
    )
      return null;
    if (
      /^(pre|pre-wrap|break-spaces)$/.test(cs.whiteSpace) ||
      /flex|grid/.test(cs.display)
    )
      return null;
    for (const e of elements) {
      const ecs = getComputedStyle(e);
      if (ecs.display === 'none') continue;
      if (
        ecs.display !== 'inline' ||
        e.children.length ||
        e.tagName.includes('-')
      )
        return null;
      const p = paintsOf(e, ecs);
      if (p.fill || p.border || p.effects || p.bgImage || p.gradient)
        return null;
      if (
        ['Top', 'Right', 'Bottom', 'Left'].some(
          (side) => (parseFloat(ecs[`padding${side}`]) || 0) > 0.5,
        )
      )
        return null;
    }
    // The text with HTML's whitespace collapsing across the runs, and each styled run's offsets.
    let text = '';
    const ranges = [];
    for (const n of nodes) {
      const ncs = n.nodeType === Node.ELEMENT_NODE ? getComputedStyle(n) : null;
      if (ncs?.display === 'none') continue;
      // A line break (`<br>`) starts a new line; the space before it collapses.
      if (n.nodeType === Node.ELEMENT_NODE && n.tagName === 'BR') {
        text = text.replace(/ $/, '') + '\n';
        continue;
      }
      let piece = (n.textContent ?? '').replace(/\s+/g, ' ');
      if (
        (!text || text.endsWith(' ') || text.endsWith('\n')) &&
        piece.startsWith(' ')
      )
        piece = piece.slice(1);
      if (!piece) continue;
      const start = text.length;
      text += piece;
      if (ncs) {
        const color = parseColor(ncs.color);
        ranges.push({
          start,
          end: text.length,
          fontFamily: firstFamily(ncs),
          fontStyle: fontStyle(ncs),
          fontWeight: Math.round(parseFloat(ncs.fontWeight)),
          fontSize: round(parseFloat(ncs.fontSize)),
          ...(color && { color }),
          textDecoration: /underline/.test(ncs.textDecorationLine)
            ? 'underline'
            : /line-through/.test(ncs.textDecorationLine)
              ? 'strikethrough'
              : 'none',
        });
      }
    }
    const trimmed = text.trimEnd();
    if (!trimmed) return null;
    // Measure the whole content: the layer wraps at the element's content width, as the browser does.
    const all = document.createRange();
    all.selectNodeContents(el);
    const rects = [...all.getClientRects()].filter(visibleBox);
    if (!rects.length) return null;
    const box = all.getBoundingClientRect();
    const color = parseColor(cs.color);
    if (!color) return null;
    const lh = px(cs.lineHeight);
    const content = Math.min(...rects.map((x) => x.height));
    const line = lh === null ? content : lh;
    // A padded inline run (`<code>` with a chip background) starts a few pixels above the text beside it: rects
    // less than half a line apart are on the same line, or one line is counted as two and wraps in FigCraft.
    const tops = rects.map((x) => (x.top + x.bottom) / 2).sort((a, b) => a - b);
    const lines = tops.filter(
      (t, i) => i === 0 || t - tops[i - 1] > line / 2,
    ).length;
    const padL =
      parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth) || 0;
    const padR =
      parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth) || 0;
    const left = r.left + padL;
    const width = Math.max(box.right - left, r.width - padL - padR);
    return {
      type: 'text',
      fcId: (el.dataset.fcId ||= String(nextId++)),
      x: round(left - r.left),
      y: round(box.top - (line - content) / 2 - r.top),
      width: round(width),
      height: round(lines * line),
      characters: trimmed,
      fontFamily: firstFamily(cs),
      fontStyle: fontStyle(cs),
      fontWeight: Math.round(parseFloat(cs.fontWeight)),
      fontSize: round(parseFloat(cs.fontSize)),
      lineHeight: round(line),
      letterSpacing: round(px(cs.letterSpacing) ?? 0),
      textAlign:
        {
          center: 'center',
          right: 'right',
          end: 'right',
          justify: 'justified',
        }[cs.textAlign] || 'left',
      textCase: 'original',
      textDecoration: 'none',
      // One line stays one line (FigCraft's metrics run slightly wider and would wrap it at the measured width).
      wrap: lines > 1,
      color,
      opacity: 1,
      ranges: ranges
        .filter((x) => x.start < trimmed.length)
        .map((x) => ({ ...x, end: Math.min(x.end, trimmed.length) })),
    };
  }

  function textLayer(node, parentRect, cs, owner, from, to) {
    const raw = node.textContent.slice(from, to);
    const preserve = /^(pre|pre-wrap|break-spaces)$/.test(cs.whiteSpace);
    const text = preserve ? raw : raw.replace(/\s+/g, ' ');
    if (!text.trim()) return null;
    const range = document.createRange();
    // Measure the trimmed text: a collapsed leading space still takes room ("icon␣are"), and the layer holds the
    // text without it, so its box must start at the first glyph.
    const lead = preserve ? 0 : raw.search(/\S/);
    range.setStart(node, from + lead);
    range.setEnd(node, from + (preserve ? raw.length : raw.trimEnd().length));
    const rects = [...range.getClientRects()].filter(visibleBox);
    if (!rects.length) return null;
    const box = range.getBoundingClientRect();
    const color = parseColor(cs.color);
    if (!color) return null;
    const lines = new Set(rects.map((r) => Math.round(r.top))).size;
    const k = scaleOf(owner, owner.getBoundingClientRect());
    const lh = px(cs.lineHeight);
    const fid = (owner.dataset.fcId ||= String(nextId++));
    // kit: composable variants: the text property the capture marked this text with (`data-fc-text`).
    const prop = owner.closest('[data-fc-text]')?.dataset.fcText;
    // The range's box is the glyphs' content area; FigCraft places text by its line box, centring the glyphs
    // in it as browsers do (half-leading). Move up by the half-leading so the glyphs land where they were.
    const content = rects[0].height;
    const line = lh === null ? content : lh * k;
    const top = box.top - (line - content) / 2;
    return {
      type: 'text',
      fcId: fid,
      ...(prop && { name: prop, prop }),
      x: round(box.left - parentRect.left),
      y: round(top - parentRect.top),
      width: round(box.width),
      height: round(lines * line),
      characters: preserve ? text : text.trim(),
      fontFamily: firstFamily(cs),
      fontStyle: fontStyle(cs),
      fontWeight: Math.round(parseFloat(cs.fontWeight)),
      fontSize: round(parseFloat(cs.fontSize) * k),
      lineHeight: round(line),
      letterSpacing: round((px(cs.letterSpacing) ?? 0) * k),
      // start/end follow the writing direction (right-to-left text starts on the right).
      textAlign:
        {
          start: cs.direction === 'rtl' ? 'right' : 'left',
          left: 'left',
          center: 'center',
          right: 'right',
          end: cs.direction === 'rtl' ? 'left' : 'right',
          justify: 'justified',
        }[cs.textAlign] || 'left',
      textCase:
        { uppercase: 'upper', lowercase: 'lower', capitalize: 'title' }[
          cs.textTransform
        ] || 'original',
      textDecoration: /underline/.test(cs.textDecorationLine)
        ? 'underline'
        : /line-through/.test(cs.textDecorationLine)
          ? 'strikethrough'
          : 'none',
      wrap: lines > 1,
      color,
      opacity: 1,
    };
  }

  function svgLayer(el, parentRect) {
    const r = el.getBoundingClientRect();
    if (!visibleBox(r)) return null;
    const clone = el.cloneNode(true);
    const src = [el, ...el.querySelectorAll('*')];
    const dst = [clone, ...clone.querySelectorAll('*')];
    const colors = [];
    src.forEach((s, i) => {
      const cs = getComputedStyle(s);
      const d = dst[i];
      for (const p of [
        'fill',
        'stroke',
        'stroke-width',
        'stroke-dasharray',
        'stroke-dashoffset',
        'stroke-linecap',
        'stroke-linejoin',
        'opacity',
        'fill-opacity',
        'stroke-opacity',
        'fill-rule',
        'visibility',
        'display',
      ]) {
        const v = cs.getPropertyValue(p);
        if (v) d.style.setProperty(p, v);
      }
      if (s instanceof SVGGeometryElement && cs.strokeDasharray !== 'none') {
        const dashes = cs.strokeDasharray
          .split(/[ ,]+/)
          .map(parseFloat)
          .filter((n) => !isNaN(n));
        const offset = parseFloat(cs.strokeDashoffset) || 0;
        let len = 0;
        try {
          len = s.getTotalLength();
        } catch {
          // a shape without a path length: drawn as it is
        }
        if (dashes.length === 1 && len && dashes[0] >= len - 0.5) {
          // One dash as long as the path: drawn fully when the offset is 0, a partial "draw-in" otherwise.
          if (Math.abs(offset) < 0.5)
            d.style.setProperty('stroke-dasharray', 'none');
          else if (Math.abs(offset) >= len - 0.5)
            d.style.setProperty('stroke', 'none');
        }
      }
      if (cs.transform && cs.transform !== 'none' && i > 0)
        d.style.setProperty('transform', cs.transform);
      if (cs.transformOrigin && i > 0)
        d.style.setProperty('transform-origin', cs.transformOrigin);
      colors.push(cs.fill, cs.stroke);
      d.removeAttribute('class');
    });
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(round(r.width)));
    clone.setAttribute('height', String(round(r.height)));
    clone.style.removeProperty('transform');
    const fid = (el.dataset.fcId ||= String(nextId++));
    return {
      type: 'svg',
      fcId: fid,
      name: layerName(el),
      x: round(r.left - parentRect.left),
      y: round(r.top - parentRect.top),
      width: round(r.width),
      height: round(r.height),
      markup: clone.outerHTML,
      opacity: +getComputedStyle(el).opacity,
    };
  }

  // kit: composable variants (compose marks `data-fc-*` set by the capture).
  /**
   * Auto layout for a frame of a composable variant, close to what the browser shows but not necessarily exact:
   * `opt` gives `direction` (default: the flex direction, else vertical), and optionally `gap`, `padding`,
   * `mainAlign`, `crossAlign`, `sizingH`, `sizingV`. Children in flow are ordered by position; a child that spans
   * the inner cross size fills it (`fill`), absolutely positioned children stay where they are (`absolute`).
   */
  function forcedLayout(el, cs, w, h, kids, opt) {
    const row =
      (opt.direction ??
        (/flex/.test(cs.display) && /^row/.test(cs.flexDirection) ? 'horizontal' : 'vertical')) ===
      'horizontal';
    const pad = opt.padding
      ? [opt.padding].flat().length === 4
        ? opt.padding
        : [0, 1, 2, 3].map(() => +opt.padding)
      : ['Top', 'Right', 'Bottom', 'Left'].map(
          (s) => (parseFloat(cs[`padding${s}`]) || 0) + (parseFloat(cs[`border${s}Width`]) || 0),
        );
    const pos = (k) => (row ? k.x : k.y);
    const size = (k) => (row ? k.width : k.height);
    const cpos = (k) => (row ? k.y : k.x);
    const csize = (k) => (row ? k.height : k.width);
    // A part the composable layer asks to flow (`flow` in its layout options: a field's label) joins the auto layout
    // while its rendered box lies within the frame's height, so a consumer can move it with the padding; where it
    // sticks out (the floated label in the notch of the outline) it keeps its place, whatever its CSS position: the
    // outline's label is `position: relative` and lifted by its transform, so in flow the layout would centre it again.
    for (const k of kids)
      if (k.flow) k.absolute = !(k.x >= 0 && k.y >= 0 && k.y + k.height <= h + EPS);
    for (const k of kids) if (k.absolute) k.layoutAbsolute = true;
    const flow = kids.filter((k) => !k.absolute);
    flow.sort((a, b) => pos(a) - pos(b));
    // Auto layout stacks in list order: in-flow children by position, the absolute ones after them.
    kids.splice(0, kids.length, ...flow, ...kids.filter((k) => k.absolute));
    const gaps = flow.slice(1).map((k, i) => pos(k) - (pos(flow[i]) + size(flow[i])));
    // The smallest gap; a negative one where children overlap (a list item's baseline-aligned lines).
    const gap = opt.gap ?? (gaps.length ? Math.min(...gaps) : 0);
    const mainIdx = row ? [3, 1] : [0, 2];
    const crossIdx = row ? [0, 2] : [3, 1];
    const padding = [...pad];
    const packed = !opt.mainAlign || opt.mainAlign === 'min';
    if (flow.length && !opt.padding) {
      // Packed at the start: the first child's offset is the padding (margins included, negative ones too).
      if (packed) padding[mainIdx[0]] = Math.max(0, pos(flow[0]));
      padding[crossIdx[0]] = Math.max(0, Math.min(padding[crossIdx[0]], ...flow.map(cpos)));
    }
    const crossInner = (row ? h : w) - padding[crossIdx[0]] - padding[crossIdx[1]];
    // A child that spans the frame across fills it only where the browser stretches it (block width, flex
    // `align-items: stretch`, `height: 100%`): grown across for a moment, the frame shows whether it follows. One
    // that keeps its own size (a slide toggle's 32 px switch, centred next to a one-line label) must not stretch when
    // a longer content makes the frame taller.
    const stretches = (k) => {
      if (!(k.el instanceof Element)) return true;
      const prop = row ? 'height' : 'width';
      const saved = [prop, `min-${prop}`, `max-${prop}`].map((p) => [
        p,
        el.style.getPropertyValue(p),
        el.style.getPropertyPriority(p),
      ]);
      const before = k.el.getBoundingClientRect()[prop];
      const grown = `${el.getBoundingClientRect()[prop] + 24}px`;
      el.style.setProperty(prop, grown, 'important');
      el.style.setProperty(`min-${prop}`, grown, 'important');
      el.style.setProperty(`max-${prop}`, 'none', 'important');
      const after = k.el.getBoundingClientRect()[prop];
      for (const [p, v, prio] of saved)
        v ? el.style.setProperty(p, v, prio) : el.style.removeProperty(p);
      return after > before + 1;
    };
    for (const k of flow) {
      // Texts of a column wrap at its width (an override longer than the placeholder wraps, as in the browser).
      if (k.type === 'text' ? !row : Math.abs(csize(k) - crossInner) <= EPS && stretches(k))
        k[row ? 'layoutSizingV' : 'layoutSizingH'] = 'fill';
      // A child that takes the remaining room (`grow` in its layout options, like flex: 1).
      if (k.grow) k[row ? 'layoutSizingH' : 'layoutSizingV'] = 'fill';
    }
    const used = flow.reduce((s, k) => s + size(k), 0) + gap * Math.max(0, flow.length - 1);
    const natMain = padding[mainIdx[0]] + used + padding[mainIdx[1]];
    // An empty frame (a slot) hugs; one whose children all keep their place (the notch around a floated label) keeps
    // its size.
    const hugMain = flow.length ? Math.abs(natMain - (row ? w : h)) <= 2 * EPS : !kids.length;
    if (flow.length && !opt.padding && hugMain && packed)
      padding[mainIdx[1]] = Math.max(0, (row ? w : h) - padding[mainIdx[0]] - used);
    // Hug across only where the children make the size (else a 56 px FAB would shrink to its icon).
    const natCross = padding[crossIdx[0]] + Math.max(0, ...flow.map(csize)) + padding[crossIdx[1]];
    const hugCross = flow.length > 0 && Math.abs(natCross - (row ? h : w)) <= EPS;
    const hug = [hugMain, hugCross].map((x) => (x ? 'hug' : 'fixed'));
    return {
      layout: row ? 'horizontal' : 'vertical',
      gap: round(gap),
      padding: padding.map(round),
      mainAlign: opt.mainAlign ?? 'min',
      crossAlign: opt.crossAlign ?? (row ? 'center' : 'min'),
      sizingH: opt.sizingH ?? (row ? hug[0] : hug[1]),
      sizingV: opt.sizingV ?? (row ? hug[1] : hug[0]),
    };
  }

  /**
   * Checks whether FigCraft's auto layout would place the children exactly where the browser did.
   * Returns the layout props when it does, otherwise null (the frame keeps absolute positions).
   */
  let unmapped = null;
  const no = (reason) => {
    unmapped = reason;
    return null;
  };
  function verifiedLayout(el, cs, w, h, kids) {
    unmapped = null;
    if (!/flex/.test(cs.display) || kids.length === 0) return null;
    if (cs.flexWrap !== 'nowrap') return no('wrap');
    if (kids.some((k) => k.absolute)) return no('absolute child');
    const row = cs.flexDirection === 'row';
    if (!row && cs.flexDirection !== 'column') return no('direction');
    const pad = ['Top', 'Right', 'Bottom', 'Left'].map(
      (s) =>
        (parseFloat(cs[`padding${s}`]) || 0) +
        (parseFloat(cs[`border${s}Width`]) || 0),
    );
    const mainStart = row ? pad[3] : pad[0];
    const mainEnd = row ? pad[1] : pad[2];
    const crossStart = row ? pad[0] : pad[3];
    const crossEnd = row ? pad[2] : pad[1];
    const mainSize = row ? w : h;
    const crossSize = row ? h : w;
    const pos = (k) => (row ? k.x : k.y);
    const size = (k) => (row ? k.width : k.height);
    const cpos = (k) => (row ? k.y : k.x);
    const csize = (k) => (row ? k.height : k.width);
    const sorted = [...kids].sort((a, b) => pos(a) - pos(b));
    // The visual order differs from the DOM order (`order`, `*-reverse`): auto layout stacks in list order, so the children are
    // listed in the order they are seen (the gaps are checked below, so nothing overlaps).
    const reordered = sorted.some((k, i) => k !== kids[i]);
    const total = sorted.reduce((s, k) => s + size(k), 0);
    const gaps = sorted
      .slice(1)
      .map((k, i) => pos(k) - (pos(sorted[i]) + size(sorted[i])));
    const gap = gaps.length ? gaps[0] : 0;
    if (gaps.some((g) => Math.abs(g - gap) > EPS) || gap < -EPS) return no('gap');
    const used = total + gap * gaps.length;
    const free = mainSize - mainStart - mainEnd - used;
    const jc = cs.justifyContent;
    let mainAlign = 'min';
    let start = mainStart;
    if (/center/.test(jc)) {
      mainAlign = 'center';
      start = mainStart + free / 2;
    } else if (/(flex-)?end|right/.test(jc)) {
      mainAlign = 'max';
      start = mainStart + free;
    } else if (jc === 'space-between' && sorted.length > 1) {
      mainAlign = 'spaceBetween';
      start = mainStart;
    }
    if (
      mainAlign !== 'spaceBetween' &&
      Math.abs(pos(sorted[0]) - start) > EPS
    ) {
      // A single child placed by margins: try the other alignments before giving up.
      const tries = [
        ['min', mainStart],
        ['center', mainStart + free / 2],
        ['max', mainStart + free],
      ];
      const hit = tries.find(([, s]) => Math.abs(pos(sorted[0]) - s) <= EPS);
      if (!hit) return no('main alignment');
      [mainAlign, start] = hit;
    }
    const crossInner = crossSize - crossStart - crossEnd;
    const crossAligns = ['min', 'center', 'max'];
    const crossOf = (a, k) =>
      a === 'min'
        ? crossStart
        : a === 'center'
          ? crossStart + (crossInner - csize(k)) / 2
          : crossStart + crossInner - csize(k);
    const crossAlign = crossAligns.find((a) =>
      sorted.every((k) => Math.abs(cpos(k) - crossOf(a, k)) <= EPS),
    );
    if (!crossAlign) return no('cross alignment');
    const natMain = mainStart + used + mainEnd;
    const natCross = crossStart + Math.max(...sorted.map(csize)) + crossEnd;
    // a child that grows (a spacer, flex-1) takes the free room: the row is not the size of its children
    const hugMain =
      Math.abs(natMain - mainSize) <= EPS && mainAlign !== 'spaceBetween' && !sorted.some((k) => k.grow);
    const hugCross = Math.abs(natCross - crossSize) <= EPS;
    if (reordered) kids.splice(0, kids.length, ...sorted);
    return {
      layout: row ? 'horizontal' : 'vertical',
      gap: round(mainAlign === 'spaceBetween' ? 0 : gap),
      padding: pad.map(round),
      mainAlign,
      crossAlign,
      sizingH: (row ? hugMain : hugCross) ? 'hug' : 'fixed',
      sizingV: (row ? hugCross : hugMain) ? 'hug' : 'fixed',
    };
  }

  /**
   * Adds the empty growing children of a flex container to `kids` as spacer frames (in document order) and marks every
   * child that grows. Only direct children in flow count.
   */
  function addSpacers(el, kids, r, parentRect) {
    for (const k of kids)
      if (k.el instanceof Element && k.el.parentElement === el && +getComputedStyle(k.el).flexGrow > 0) k.grow = true;
    for (const c of el.children) {
      if (kids.some((k) => k.el && (k.el === c || c.contains(k.el)))) continue;
      const ccs = getComputedStyle(c);
      if (!(+ccs.flexGrow > 0) || ccs.display === 'none' || ccs.display === 'contents' || /absolute|fixed/.test(ccs.position)) continue;
      const cr = c.getBoundingClientRect();
      const spacer = {
        type: 'frame',
        name: 'spacer',
        el: c,
        spacer: true,
        grow: true,
        x: round(cr.left - r.left),
        y: round(cr.top - r.top),
        width: round(cr.width),
        height: round(cr.height),
        opacity: 1,
        clip: false,
        children: [],
      };
      const at = kids.findIndex((k) => k.el && c.compareDocumentPosition(k.el) & Node.DOCUMENT_POSITION_FOLLOWING);
      kids.splice(at < 0 ? kids.length : at, 0, spacer);
    }
    // A transparent wrapper paints nothing, so its children are lifted into the row: but the wrapper is the flex item (a 48px
    // box with a 24px icon centred in it), and its box, not the icon's, makes the gaps. It stays a frame of its box.
    for (const c of el.children) {
      const group = kids.filter((k) => k.el && k.el !== c && c.contains(k.el));
      if (!group.length || kids.some((k) => k.el === c)) continue;
      const ccs = getComputedStyle(c);
      // `display: contents` has no box: its children are the flex items
      if (ccs.display === 'none' || ccs.display === 'contents' || /absolute|fixed/.test(ccs.position)) continue;
      const cr = c.getBoundingClientRect();
      const wx = round(cr.left - r.left);
      const wy = round(cr.top - r.top);
      const left = Math.min(...group.map((k) => k.x));
      const top = Math.min(...group.map((k) => k.y));
      const right = Math.max(...group.map((k) => k.x + k.width));
      const bottom = Math.max(...group.map((k) => k.y + k.height));
      if (Math.abs(left - wx) < 1 && Math.abs(top - wy) < 1 && Math.abs(right - (wx + cr.width)) < 1 && Math.abs(bottom - (wy + cr.height)) < 1) continue;
      const wrapper = {
        type: 'frame',
        name: layerName(c),
        el: c,
        wrapper: true,
        x: wx,
        y: wy,
        width: round(cr.width),
        height: round(cr.height),
        opacity: 1,
        clip: false,
        children: group.map((k) => ({ ...k, x: round(k.x - wx), y: round(k.y - wy) })),
      };
      const first = kids.indexOf(group[0]);
      for (const k of group) kids.splice(kids.indexOf(k), 1);
      kids.splice(Math.min(first, kids.length), 0, wrapper);
    }
  }

  /** CSS paint order inside a stacking context: negative z, in-flow, positioned (z auto/0), positive z. */
  function paintKey(cs) {
    const positioned = cs.position !== 'static';
    const z = cs.zIndex === 'auto' ? 0 : parseInt(cs.zIndex, 10) || 0;
    if (z < 0) return [-1, z];
    if (z > 0 && (positioned || /flex|grid/.test(cs.display))) return [2, z];
    return [positioned ? 1 : 0, 0];
  }
  const withKey = (layers, cs) =>
    layers.map((l) => (l.pk ? l : { ...l, pk: paintKey(cs) }));

  /** The box an absolutely (or fixed) positioned element is placed in; null for the viewport. */
  function containingBlock(el, position) {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (position === 'absolute' && cs.position !== 'static') return p;
      if (
        cs.transform !== 'none' ||
        cs.filter !== 'none' ||
        cs.perspective !== 'none' ||
        /paint|layout|strict|content/.test(cs.contain) ||
        /transform|filter/.test(cs.willChange)
      )
        return p;
    }
    return null;
  }

  /**
   * Layers of an absolutely positioned element remember its containing block (`esc`): `overflow` clips such an
   * element only when the clipping box is that block or inside it (an MDC chip's outline is the `::before` of its
   * clipped action, placed in the whole chip).
   */
  let rootSet = new Set();

  /**
   * The composable kit set (`window.__fcCompose`, from angular-components.composition.json) whose root this
   * element is: its variant values, texts and booleans as the contract's selectors read them, and each slot's
   * content serialized like any other subtree (relative to the slot element).
   */
  const rootCache = new Map();
  /**
   * The contract's root plus the element spellings its templates list (`<button mat-flat-button>` →
   * `button[mat-flat-button]`): Angular renders the attribute the template used, not the set's canonical one.
   */
  function composeRoots(selector, set) {
    if (!rootCache.has(selector)) {
      const roots = new Set([set.root ?? selector]);
      const tag = /^([a-z][\w-]*)/i.exec(set.root ?? selector)?.[1];
      for (const t of Object.keys(set.templates ?? {})) {
        const m = /^<([a-z][\w-]*)\s+([a-z][\w-]*)[\s>=]/i.exec(t);
        if (
          m &&
          tag &&
          m[1].toLowerCase() === tag.toLowerCase() &&
          /^mat-/.test(m[2])
        )
          roots.add(`${m[1]}[${m[2]}]`);
      }
      rootCache.set(selector, [...roots].join(', '));
    }
    return rootCache.get(selector);
  }

  function composeSetOf(el) {
    const sets = window.__fcCompose;
    if (!sets || !(el instanceof Element)) return null;
    // The most specific root wins: a `<mat-form-field>` holding a `<mat-select>` is the select set
    // (`mat-form-field:has(mat-select)`), not the plain form field listed before it.
    let best = null;
    for (const [selector, set] of Object.entries(sets)) {
      try {
        if (!el.matches(composeRoots(selector, set))) continue;
        const weight = String(set.root ?? selector).length;
        if (!best || weight > best[2]) best = [selector, set, weight];
      } catch {
        // A selector this browser cannot parse: not composable.
      }
    }
    return best && [best[0], best[1]];
  }

  /**
   * The text a property shows: the element's own text, without icon ligatures inside it (a panel title
   * `<mat-icon>description</mat-icon> General` reads "General"), unless the element is the icon itself.
   */
  function textOf(node) {
    // A text field shows its value, or its placeholder while empty.
    if (node.matches?.('input, textarea'))
      return node.value || node.getAttribute('placeholder') || '';
    if (node.matches?.('mat-icon, .mat-icon'))
      return (node.textContent ?? '').trim();
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let out = '';
    for (let t = walker.nextNode(); t; t = walker.nextNode())
      if (!t.parentElement?.closest('mat-icon, .mat-icon'))
        out += ` ${t.textContent}`; // separate elements read as separate words
    // An element that holds nothing but an icon (`<div mat-card-avatar><mat-icon>error</mat-icon></div>`)
    // shows that icon; empty, the kit's default (`account_circle`) would be drawn instead.
    return (
      out.replace(/\s+/g, ' ').trim() ||
      (node.textContent ?? '').replace(/\s+/g, ' ').trim()
    );
  }

  /**
   * viewer: the boxes of a Material element's own parts as the app lays them out (relative to the element), named
   * like the kit names its layers (`div.mat-mdc-form-field-flex`). The kit's composable set was captured from
   * Material's own examples; our CSS, a longer label or a missing prefix lays the parts out differently, and the
   * build moves the instance's layers to these boxes. Slot content is left out (it is drawn on its own).
   */
  function partsOf(el, r, slotNodes, covered) {
    const out = [];
    const visit = (node, inSlot) => {
      for (const c of node.children) {
        // Inside a slot only the parts the kit draws itself (a card header's title and avatar) are its layers;
        // the rest is projected content.
        if (inSlot && !covered.some((t) => c === t || c.contains(t))) continue;
        const slot = slotNodes.some((sn) => sn && sn === c);
        // A slot holding no part of the kit's own (a card's content) gets its content as one block placed at
        // the slot's box, offsets included: its padding is then already in that content.
        const contentOnly =
          slot && !covered.some((t) => c !== t && c.contains(t));
        const cs = getComputedStyle(c);
        // Hidden parts (a tab group's inactive bodies, `aria-hidden`) are not what the kit draws.
        if (
          cs.display === 'none' ||
          cs.visibility === 'hidden' ||
          c.getAttribute('aria-hidden') === 'true'
        )
          continue;
        const b = c.getBoundingClientRect();
        if (b.width > 0 && b.height > 0)
          out.push({
            name: layerName(c),
            x: round(b.left - r.left),
            y: round(b.top - r.top),
            width: round(b.width),
            height: round(b.height),
            padding: contentOnly
              ? [0, 0, 0, 0]
              : ['Top', 'Right', 'Bottom', 'Left'].map((side) =>
                  round(
                    (parseFloat(cs[`padding${side}`]) || 0) +
                      (parseFloat(cs[`border${side}Width`]) || 0),
                  ),
                ),
            ...(contentOnly && { contentOnly: true }),
          });
        if (out.length < 80) visit(c, inSlot || slot);
      }
    };
    visit(el, false);
    const cs = getComputedStyle(el);
    out.unshift({
      name: ':root',
      x: 0,
      y: 0,
      width: round(r.width),
      height: round(r.height),
      // A button wider than its content (`w-full`) centres it: Material's `justify-content: center`.
      ...(/^(center|space-around|space-evenly)$/.test(cs.justifyContent) &&
        /flex/.test(cs.display) && { centred: true }),
      padding: ['Top', 'Right', 'Bottom', 'Left'].map((side) =>
        round(
          (parseFloat(cs[`padding${side}`]) || 0) +
            (parseFloat(cs[`border${side}Width`]) || 0),
        ),
      ),
    });
    return out;
  }

  function composeLayer(el, r, parentRect) {
    const found = composeSetOf(el);
    if (!found || !visibleBox(r)) return null;
    const [selector, set] = found;
    const q = (sel) => {
      try {
        if (sel === ':scope') return el;
        // The kit names the field's text `input`; a multi-line field holds a textarea in its place.
        if (sel === 'input') return el.querySelector('input, textarea');
        return el.querySelector(sel);
      } catch {
        return null;
      }
    };
    const qAll = (sel) => {
      try {
        return el.querySelectorAll(sel);
      } catch {
        return null;
      }
    };
    const variants = {};
    for (const [prop, v] of Object.entries(set.variants ?? {})) {
      let value = v.default;
      for (const [option, css] of Object.entries(v.match ?? {})) {
        try {
          if (el.matches(css)) {
            value = option;
            break;
          }
        } catch {
          // ignore
        }
      }
      variants[prop] = value;
    }
    const texts = {};
    // A text the kit draws as an icon but the app fills with plain text (`<span matSuffix>MB</span>` in the
    // suffix the kit fills with `<mat-icon matIconSuffix>`): drawn in the app's font, not as an icon ligature.
    const textFonts = {};
    // viewer: an icon the app puts inside the label (`<button matButton><mat-icon>add</mat-icon><span>Add CID…`)
    // instead of beside it is still the button's leading icon: the kit's icon property and its boolean read it.
    const iconSelector = set.text?.icon?.selector;
    const labelIcon = () => {
      const label = set.text?.label && q(set.text.label.selector);
      const first = label?.firstElementChild;
      return first?.matches('mat-icon, .mat-icon') &&
        getComputedStyle(first).display !== 'none'
        ? first
        : null;
    };
    const ofSelector = (sel) =>
      q(sel) ?? (sel === iconSelector ? labelIcon() : null);
    for (const [prop, t] of Object.entries(set.text ?? {})) {
      let node = ofSelector(t.selector);
      // The first match is empty (a spacer `<span>` before the tree node's name): the first one with text.
      if (node && !(node.textContent ?? '').trim())
        node =
          [...(qAll(t.selector) ?? [])].find((n) =>
            (n.textContent ?? '').trim(),
          ) ?? node;
      // Not found: the part the property's boolean shows (`showSuffixIcon` -> `.mat-mdc-form-field-icon-suffix`).
      const holder =
        set.boolean?.[`show${prop[0].toUpperCase()}${prop.slice(1)}`];
      if (!node && holder) {
        const part = q(holder.selector);
        if (
          part &&
          !part.querySelector('mat-icon, .mat-icon') &&
          (part.textContent ?? '').trim()
        ) {
          node = part;
          const cs = getComputedStyle(part.firstElementChild ?? part);
          textFonts[prop] = {
            fontFamily: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
            fontStyle: fontStyle(cs),
            fontSize: round(parseFloat(cs.fontSize)),
            color: parseColor(cs.color),
          };
        }
      }
      if (node) texts[prop] = textOf(node);
    }
    const booleans = {};
    for (const [prop, b] of Object.entries(set.boolean ?? {})) {
      const node = ofSelector(b.selector);
      booleans[prop] = !!node && getComputedStyle(node).display !== 'none';
    }
    // Elements the text and boolean properties already draw stay out of the slots (a card header's title).
    // A boolean that shows or hides a slot (`showMedia` and the `media` slot) draws nothing itself.
    const slotSelectors = Object.values(set.slots ?? {}).map(
      (sl) => sl.selector,
    );
    const covered = [
      ...Object.values(set.text ?? {}),
      ...Object.values(set.boolean ?? {}).filter(
        (b) => !slotSelectors.includes(b.selector),
      ),
    ]
      .map((t) => ofSelector(t.selector))
      .filter(Boolean);
    const slots = {};
    for (const [prop, sl] of Object.entries(set.slots ?? {})) {
      // The kit's default slot content is a placeholder ("Content"): a slot the template leaves empty or out is
      // drawn empty. Except where a property already draws it: a slot a boolean shows or hides (the card header,
      // hidden by `showHeader`), or one holding a text property (the header's title) keeps its default content.
      const node = q(sl.selector);
      const toggled = Object.values(set.boolean ?? {}).some(
        (b) => b.selector === sl.selector,
      );
      if (!node) {
        if (!toggled)
          slots[prop] = { x: 0, y: 0, width: 0, height: 0, children: [] };
        continue;
      }
      const sr = node.getBoundingClientRect();
      // A slot that is itself the content (`<img mat-card-image>`) is drawn as that element.
      const own =
        !node.children.length &&
        /^(IMG|CANVAS|SVG|PICTURE|VIDEO)$/i.test(node.tagName);
      // Loose text in the slot element counts too (`<mat-panel-title><mat-icon>tune</mat-icon> Advanced</…>`).
      // A slot holding only text a property already draws (a plain panel title) keeps the property.
      const ncs = getComputedStyle(node);
      const rich = [...node.children].some(
        (c) => !covered.some((t) => c === t || c.contains(t)),
      );
      const children = (
        own ? [node] : rich ? [...node.childNodes] : [...node.children]
      )
        .filter(
          (c) =>
            c.nodeType === Node.TEXT_NODE ||
            !covered.some((t) => c === t || c.contains(t)),
        )
        .flatMap((c) =>
          c.nodeType === Node.TEXT_NODE
            ? textLayers(c, sr, ncs, node)
            : c.nodeType === Node.ELEMENT_NODE
              ? walk(c, sr)
              : [],
        );
      if (!children.length && covered.some((t) => node.contains(t))) continue;
      slots[prop] = {
        x: round(sr.left - r.left),
        y: round(sr.top - r.top),
        width: round(sr.width),
        height: round(sr.height),
        children,
      };
    }
    // viewer: content the app pins over the container (`position: absolute`, a progress bar along a card's top
    // edge, `rxapCardProgressBar`) is in no slot and moves nothing: drawn as layers above the instance.
    const pinned = Object.keys(set.slots ?? {}).length
      ? [...el.children].filter((c) => {
          const ccs = getComputedStyle(c);
          if (!/absolute|fixed/.test(ccs.position)) return false;
          if (ccs.display === 'none' || ccs.visibility === 'hidden')
            return false;
          const b = c.getBoundingClientRect();
          if (!(b.width > 0 && b.height > 0)) return false;
          // Material's own layers inside the container (ripples, focus indicators) are the kit's.
          const own =
            /^(DIV|SPAN)$/.test(c.tagName) &&
            [...c.classList].every((k) =>
              /^(mat-mdc-|mdc-|cdk-|mat-focus)/.test(k),
            );
          return !own && !covered.some((t) => t === c || c.contains(t));
        })
      : [];
    pinned.forEach((c) => covered.push(c));
    // Media above a card's header that is not marked `mat-card-image` (a padded `<div><img></div>`, which keeps the
    // card's inset): the `media` slot shows it, as the app puts it before the header.
    const header = set.slots?.media && q('mat-card-header');
    if (header && !slots.media?.children?.length) {
      const top = header.getBoundingClientRect().top;
      const slotNodes = Object.values(set.slots)
        .map((sl) => q(sl.selector))
        .filter(Boolean);
      const above = [...el.children].filter(
        (c) =>
          !slotNodes.some((n) => n === c || n.contains(c) || c.contains(n)) &&
          c.getBoundingClientRect().height > 0 &&
          c.getBoundingClientRect().bottom <= top + 1,
      );
      if (above.length) {
        const boxes = above.map((c) => c.getBoundingClientRect());
        const ur = {
          left: r.left,
          top: Math.min(...boxes.map((b) => b.top)),
          width: r.width,
          height:
            Math.max(...boxes.map((b) => b.bottom)) -
            Math.min(...boxes.map((b) => b.top)),
        };
        slots.media = {
          x: 0,
          y: round(ur.top - r.top),
          width: round(ur.width),
          height: round(ur.height),
          children: above.flatMap((c) => walk(c, ur)),
          // Not an `[mat-card-image]`: the kit's image frame (its padding, its placeholder surface) is not there.
          loose: true,
        };
        booleans.showMedia = true;
        above.forEach((c) => covered.push(c));
      }
    }
    // Content projected straight into the container, outside every slot element (`<mat-card><div>…`), is what
    // its `content` slot shows: Material's default <ng-content> takes it.
    if (set.slots?.content && !slots.content?.children?.length) {
      const slotNodes = Object.values(set.slots)
        .map((sl) => q(sl.selector))
        .filter(Boolean);
      // Layers Material puts over the whole container (focus or state layers) are not projected content; they are
      // empty. A component host that fills the container with text of its own (a dialog without
      // `mat-dialog-content`, as `rxap-environment`) is.
      const whole = (c) => {
        const b = c.getBoundingClientRect();
        return (
          b.width >= r.width - 1 &&
          b.height >= r.height - 1 &&
          !c.textContent.trim()
        );
      };
      // A host with `display: contents` (a dialog component's host) has no box: its children are the content.
      const unwrap = (c) =>
        getComputedStyle(c).display === 'contents'
          ? [...c.children].flatMap(unwrap)
          : [c];
      const loose = [...el.children]
        .flatMap(unwrap)
        .filter(
          (c) =>
            !slotNodes.some((n) => n === c || n.contains(c) || c.contains(n)) &&
            !covered.some((t) => c === t || c.contains(t) || t.contains(c)) &&
            !whole(c),
        );
      const boxes = loose
        .map((c) => c.getBoundingClientRect())
        .filter((b) => b.width > 0 && b.height > 0);
      if (boxes.length) {
        const left = Math.min(...boxes.map((b) => b.left));
        const top = Math.min(...boxes.map((b) => b.top));
        const right = Math.max(...boxes.map((b) => b.right));
        const bottom = Math.max(...boxes.map((b) => b.bottom));
        const ur = { left, top, width: right - left, height: bottom - top };
        slots.content = {
          x: round(left - r.left),
          y: round(top - r.top),
          width: round(ur.width),
          height: round(ur.height),
          children: loose.flatMap((c) => walk(c, ur)),
          // Not the slot element's content: the kit's slot frame must not add its own padding around it.
          loose: true,
        };
      }
    }
    return {
      type: 'instance',
      fcId: (el.dataset.fcId ||= String(nextId++)),
      name: layerName(el),
      selector,
      component: set.component,
      x: round(r.left - parentRect.left),
      y: round(r.top - parentRect.top),
      width: round(r.width),
      height: round(r.height),
      variants,
      texts,
      booleans,
      slots,
      pinned,
      // The root's background, for a token override on the element (a card or toolbar recoloured or made
      // transparent through `*-overrides`), which the build draws as a fill override.
      fill:
        selector === 'mat-icon'
          ? undefined
          : (parseColor(getComputedStyle(el).backgroundColor) ?? {
              r: 0,
              g: 0,
              b: 0,
              a: 0,
            }),
      // mat-icon paints in `currentColor`: the colour it inherits is drawn as an override on its glyph.
      color:
        selector === 'mat-icon'
          ? parseColor(getComputedStyle(el).color)
          : undefined,
      // The kit's glyph is 24px; an icon the app sizes otherwise (`text-[32px]`, `!size-4`) draws its glyph
      // at the font size it renders with, or the glyph is cut by the smaller box or sits in a corner of the
      // larger one.
      glyphSize:
        selector === 'mat-icon'
          ? round(parseFloat(getComputedStyle(el).fontSize))
          : undefined,
      // Text properties the app centres or right-aligns (a card title with `text-center`).
      // Text properties whose box the app sets: centred or right-aligned (a card title with `text-center`), or
      // wrapping onto more lines (a card subtitle in a narrow column). The kit's text hugs its content on one line,
      // so it takes the width of the element's content box, wraps there and grows downwards.
      textAligns: Object.fromEntries(
        Object.entries(set.text ?? {})
          .map(([prop, t]) => [prop, q(t.selector)])
          .filter(([prop, node]) => node && texts[prop])
          .map(([prop, node]) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            const rects = [...range.getClientRects()].filter(
              (x) => x.width > 0 && x.height > 0,
            );
            const mids = rects
              .map((x) => (x.top + x.bottom) / 2)
              .sort((a, b) => a - b);
            const lh = Math.min(...rects.map((x) => x.height));
            const lines = mids.filter(
              (m, i) => i === 0 || m - mids[i - 1] > lh / 2,
            ).length;
            const cs = getComputedStyle(node);
            const box = node.getBoundingClientRect();
            const width =
              box.width -
              (parseFloat(cs.paddingLeft) || 0) -
              (parseFloat(cs.paddingRight) || 0) -
              (parseFloat(cs.borderLeftWidth) || 0) -
              (parseFloat(cs.borderRightWidth) || 0);
            // A box no wider than its single line (a tab's label) needs neither: fixed to that width, the line
            // would wrap at FigCraft's rounding of the text box to whole pixels.
            const tight =
              lines <= 1 && width - range.getBoundingClientRect().width < 2;
            const align = tight
              ? 'left'
              : ({ end: 'right', start: 'left', justify: 'left' }[
                  cs.textAlign
                ] ?? cs.textAlign);
            return [prop, align, width, lines > 1];
          })
          .filter(([, a, , wraps]) => wraps || /^(center|right)$/.test(a))
          .map(([prop, a, w]) => [
            prop,
            { align: /^(center|right)$/.test(a) ? a : 'left', width: round(w) },
          ]),
      ),
      textFonts,
      iconColors: Object.fromEntries(
        Object.entries(set.text ?? {})
          .map(([prop, t]) => {
            const node = q(t.selector);
            // The icon itself (an icon button's `mat-icon`) or the only thing inside the element (a card avatar's
            // div). A title with an icon before its words (`<h2 mat-dialog-title><mat-icon>warning</mat-icon> …`)
            // shows its words, which keep their own colour.
            const icon = node?.matches?.('mat-icon, .mat-icon')
              ? node
              : texts[prop] ===
                  (node?.textContent ?? '').replace(/\s+/g, ' ').trim()
                ? node?.querySelector?.('mat-icon, .mat-icon')
                : null;
            return [prop, icon];
          })
          .filter(([, icon]) => icon && selector !== 'mat-icon')
          .map(([prop, icon]) => [
            prop,
            parseColor(getComputedStyle(icon).color),
          ]),
      ),
      parts: partsOf(
        el,
        r,
        Object.values(set.slots ?? {}).map((sl) => q(sl.selector)),
        covered,
      ),
    };
  }

  const CLICK_TAGS = new Set([
    'a',
    'button',
    'summary',
    'mat-checkbox',
    'mat-chip-option',
    'mat-expansion-panel-header',
    'mat-list-option',
    'mat-option',
    'mat-radio-button',
    'mat-slide-toggle',
    'mat-form-field',
    'mat-select',
    'mat-slider',
    'select',
  ]);
  const CLICK_SELECTOR = [
    ...CLICK_TAGS,
    '[role=button]',
    '[role=menuitem]',
    '[role=tab]',
    '[role=link]',
  ].join(',');
  /**
   * The element a reader clicks, as its tag (`a`, `button`, `mat-form-field`, …), or null. An element with a
   * click handler and no role (a tree row, a card) shows itself by `cursor: pointer`: the outermost such element
   * outside any button counts as a `button`.
   */
  function clickElement(el) {
    if (!(el instanceof Element)) return null;
    const tag = el.tagName.toLowerCase();
    if (CLICK_TAGS.has(tag)) return tag;
    const role = el.getAttribute('role');
    if (role === 'button' || role === 'menuitem' || role === 'tab')
      return 'button';
    if (role === 'link') return 'a';
    const parent = el.parentElement;
    if (
      el instanceof HTMLElement &&
      getComputedStyle(el).cursor === 'pointer' &&
      (!parent || getComputedStyle(parent).cursor !== 'pointer') &&
      !parent?.closest(CLICK_SELECTOR)
    )
      return 'button';
    return null;
  }

  // `window.__fcOwn`: the element selectors of the project's own components (the capture sets it); without it every
  // `ED-*` element counts (the viewer's prefix).
  function isOwnHost(el) {
    const own = window.__fcOwn;
    const tag = (el.tagName ?? '').toLowerCase();
    return Array.isArray(own) ? own.includes(tag) : /^ed-/.test(tag);
  }

  function walk(el, parentRect) {
    const out = walkBox(el, parentRect);
    // Hosts of our own components are marked, so the build can tell a Pattern (only arranges them) from a
    // Component (draws something of its own).
    if (
      isOwnHost(el) &&
      out[0] &&
      out[0].fcId === el.dataset?.fcId
    )
      out[0].host = el.tagName.toLowerCase();
    // A button or link drawn as its only child (`<a mat-icon-button><mat-icon>`, `<a>Imprint</a>` as a text) keeps
    // what it is, so the prototype puts its click there (`isClickable`, lib.mjs; keep the two lists in step).
    const click = clickElement(el);
    if (click && out.length === 1)
      out[0].pluginData = { ...out[0].pluginData, click };
    if (!(el instanceof HTMLElement) || !out.length) return out;
    const position = getComputedStyle(el).position;
    if (position !== 'absolute' && position !== 'fixed') return out;
    const cb = containingBlock(el, position);
    for (const l of out)
      if (l.esc === undefined || l.esc === el || (l.esc && el.contains(l.esc)))
        l.esc = cb;
    return out;
  }

  function walkBox(el, parentRect) {
    if (SKIP_TAGS.test(el.tagName)) return [];
    // An open popover (a CDK overlay rendered inline, e.g. the mat-select panel) sits in the top layer: it is
    // serialized as a root of its own, like the panes of the overlay container.
    if (!rootSet.has(el) && el.matches?.(':popover-open')) return [];
    if (el instanceof SVGElement && el.tagName.toLowerCase() !== 'svg')
      return [];
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || parseFloat(cs.opacity) === 0) return [];
    if (el.tagName === 'svg')
      return cs.visibility === 'hidden'
        ? []
        : withKey([svgLayer(el, parentRect)].filter(Boolean), cs);
    const hidden = cs.visibility === 'hidden';
    const r = el.getBoundingClientRect();

    // viewer: a rotated box with content (the preview ribbon turned by 45deg): laid out without its transform,
    // so its content is measured upright, then turned around its centre as a whole.
    const turn = /^matrix\(([^)]+)\)$/.exec(cs.transform);
    if (turn && el.textContent.trim() && !el.__fcUpright) {
      const [a, b] = turn[1].split(',').map(Number);
      const theta = Math.atan2(b, a);
      if (Math.abs(theta) > 0.01) {
        const cx = r.left + r.width / 2,
          cy = r.top + r.height / 2;
        const prev = el.style.getPropertyValue('transform');
        const prio = el.style.getPropertyPriority('transform');
        el.style.setProperty('transform', 'none', 'important');
        el.__fcUpright = true;
        let out;
        try {
          out = walkBox(el, parentRect);
        } finally {
          delete el.__fcUpright;
          if (prev) el.style.setProperty('transform', prev, prio);
          else el.style.removeProperty('transform');
        }
        const f = out[0];
        if (f && f.type === 'frame') {
          f.x = round(cx - f.width / 2 - parentRect.left);
          f.y = round(cy - f.height / 2 - parentRect.top);
          // FigCraft turns a layer around its centre, counter-clockwise for positive angles.
          f.rotation = round((-theta * 180) / Math.PI);
        }
        return out;
      }
    }

    // A Material element the kit has a composable set for becomes an instance of that set (viewer port).
    const composed = !hidden && composeLayer(el, r, parentRect);
    if (composed) {
      const pinned = (composed.pinned ?? []).flatMap((c) =>
        walk(c, parentRect),
      );
      delete composed.pinned;
      // the instance stands for its element: the row's spacers and wrappers are found by it (stripped like every `el`)
      composed.el = el;
      return withKey([composed, ...pinned], cs);
    }

    // Native checkboxes and radios have no CSS box to read: Chrome draws them (accent #0075ff, border #767676).
    if (
      el.tagName === 'INPUT' &&
      /^(checkbox|radio)$/.test(el.type) &&
      cs.appearance !== 'none'
    ) {
      if (hidden || !visibleBox(r)) return [];
      return withKey(
        [
          {
            type: 'svg',
            fcId: (el.dataset.fcId ||= String(nextId++)),
            name: `input[type=${el.type}]`,
            x: round(r.left - parentRect.left),
            y: round(r.top - parentRect.top),
            width: round(r.width),
            height: round(r.height),
            opacity: el.disabled ? 0.45 : 1,
            markup: nativeToggleSvg(el, r.width, r.height),
          },
        ],
        cs,
      );
    }

    // viewer: a canvas (the QR code) is drawn as an image of what it shows.
    if (el.tagName === 'CANVAS') {
      if (hidden || !visibleBox(r)) return [];
      let src = null;
      try {
        src = el.toDataURL('image/png');
      } catch {
        // A canvas tainted by a cross-origin image cannot be read.
      }
      if (!src) return [];
      return withKey(
        [
          {
            type: 'image',
            fcId: (el.dataset.fcId ||= String(nextId++)),
            name: layerName(el),
            src,
            x: round(r.left - parentRect.left),
            y: round(r.top - parentRect.top),
            width: round(r.width),
            height: round(r.height),
            radius: radii(cs, r.width, r.height),
            fit: 'fill',
            opacity: +cs.opacity,
          },
        ],
        cs,
      );
    }

    if (el.tagName === 'IMG') {
      if (hidden || !visibleBox(r)) return [];
      return withKey(
        [
          {
            type: 'image',
            fcId: (el.dataset.fcId ||= String(nextId++)),
            name: layerName(el),
            src: el.currentSrc || el.src,
            x: round(r.left - parentRect.left),
            y: round(r.top - parentRect.top),
            width: round(r.width),
            height: round(r.height),
            radius: radii(cs, r.width, r.height),
            fit: cs.objectFit,
            opacity: +cs.opacity,
          },
        ],
        cs,
      );
    }

    // A clipping box without area (a collapsed wrapper, overflow: hidden) shows none of its content.
    if (
      /hidden|clip|auto|scroll/.test(cs.overflowX + cs.overflowY) &&
      !visibleBox(r)
    )
      return [];
    const paints = hidden ? {} : paintsOf(el, cs);
    const triangle =
      !hidden && !el.children.length && cssTriangle(cs, r, paints);
    if (triangle)
      return withKey(
        [
          {
            ...triangle,
            fcId: (el.dataset.fcId ||= String(nextId++)),
            name: layerName(el),
            x: round(r.left - parentRect.left + triangle.dx),
            y: round(r.top - parentRect.top + triangle.dy),
            opacity: +cs.opacity,
          },
        ],
        cs,
      );
    const hasVisual = !!(
      paints.fill ||
      paints.border ||
      paints.effects ||
      paints.bgImage ||
      paints.gradient
    );
    const clips =
      /hidden|clip|auto|scroll/.test(cs.overflowX + cs.overflowY) &&
      visibleBox(r);
    const kids = [];
    // Children are positioned relative to this element's box when it becomes a frame; decided after.
    const rich = !hidden && richText(el, r, cs);
    for (const child of rich ? [] : el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (hidden) continue;
        kids.push(...textLayers(child, r, cs, el));
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        kids.push(...walk(child, r));
      }
    }
    if (rich) kids.push(rich);
    // viewer: a list item's marker (the browser's ::marker, not an element) as a text before its first line.
    if (
      !hidden &&
      cs.display === 'list-item' &&
      cs.listStyleType !== 'none' &&
      cs.listStylePosition === 'outside'
    ) {
      const type = cs.listStyleType;
      const index =
        [...(el.parentElement?.children ?? [])]
          .filter((c) => c.tagName === 'LI')
          .indexOf(el) + 1;
      const glyph =
        { disc: '•', circle: '◦', square: '▪' }[type] ??
        (/decimal/.test(type)
          ? `${index}.`
          : /alpha/.test(type)
            ? `${String.fromCharCode(96 + index)}.`
            : '•');
      const color = parseColor(cs.color);
      const size = parseFloat(cs.fontSize);
      const lh = px(cs.lineHeight) ?? size * 1.2;
      if (color)
        kids.push({
          type: 'text',
          fcId: (el.dataset.fcId ||= String(nextId++)),
          name: 'marker',
          x: round(-size * (glyph.length > 1 ? 1.6 : 1.1)),
          y: round(parseFloat(cs.paddingTop) || 0),
          width: round(size * glyph.length),
          height: round(lh),
          characters: glyph,
          fontFamily: firstFamily(cs),
          fontStyle: fontStyle(cs),
          fontWeight: Math.round(parseFloat(cs.fontWeight)),
          fontSize: round(size),
          lineHeight: round(lh),
          letterSpacing: 0,
          textAlign: 'left',
          textCase: 'original',
          textDecoration: 'none',
          wrap: false,
          color,
          opacity: 1,
        });
    }
    for (const k of kids) {
      const kcs = k.el ? getComputedStyle(k.el) : null;
      k.absolute = kcs ? /absolute|fixed/.test(kcs.position) : false;
      // Pinned to the window (a loading overlay): the build draws it above a layout's routed content.
      if (kcs?.position === 'fixed') k.fixed = true;
      k.pk ??= [0, 0];
    }
    const paintOrder = () => {
      // Draw order follows CSS paint order, not DOM order (e.g. an ::after surface behind a positioned icon).
      const order = kids
        .map((k, i) => [k, i])
        .sort(
          (a, b) =>
            a[0].pk[0] - b[0].pk[0] || a[0].pk[1] - b[0].pk[1] || a[1] - b[1],
        )
        .map((x) => x[0]);
      if (order.some((k, i) => k !== kids[i]))
        kids.splice(0, kids.length, ...order);
    };
    // Native form controls draw their own text; their value shows as a text layer.
    // A <select> shows its selected option; a <textarea> wraps from the top.
    const shown =
      el.tagName === 'SELECT'
        ? (el.selectedOptions?.[0]?.text ?? '')
        : el.value;
    const area = el.tagName === 'TEXTAREA';
    // A colour input shows a swatch of its value, not the value as text (Chrome: inset 4px 2px, a 1px grey edge).
    if (el.tagName === 'INPUT' && el.type === 'color' && !hidden) {
      const padX =
        (parseFloat(cs.paddingLeft) || 0) +
        (parseFloat(cs.borderLeftWidth) || 0) +
        2;
      const padY =
        (parseFloat(cs.paddingTop) || 0) +
        (parseFloat(cs.borderTopWidth) || 0) +
        4;
      const w = round(r.width - padX * 2),
        h = round(r.height - padY * 2);
      if (w > 0 && h > 0)
        kids.push({
          type: 'svg',
          fcId: (el.dataset.fcId ||= String(nextId++)),
          name: 'swatch',
          x: round(padX),
          y: round(padY),
          width: w,
          height: h,
          opacity: 1,
          markup: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" fill="${el.value}" stroke="#777777"/></svg>`,
        });
    } else if (
      /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) &&
      !hidden &&
      shown &&
      !/checkbox|radio|range|hidden/.test(el.type)
    ) {
      const color = parseColor(cs.color);
      const pad = ['Top', 'Left'].map(
        (s) =>
          (parseFloat(cs[`padding${s}`]) || 0) +
          (parseFloat(cs[`border${s}Width`]) || 0),
      );
      const lh = px(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
      if (color)
        kids.push({
          type: 'text',
          fcId: (el.dataset.fcId ||= String(nextId++)),
          x: pad[1],
          y: area ? pad[0] : round((r.height - lh) / 2),
          width: round(r.width - pad[1] * 2),
          height: area ? round(r.height - pad[0] * 2) : lh,
          characters: shown,
          fontFamily: firstFamily(cs),
          fontStyle: fontStyle(cs),
          fontSize: parseFloat(cs.fontSize),
          lineHeight: px(cs.lineHeight) ?? 'auto',
          letterSpacing: px(cs.letterSpacing) ?? 0,
          textAlign: 'left',
          textCase: 'original',
          textDecoration: 'none',
          wrap: area,
          color,
          opacity: 1,
        });
    } else if (
      (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') &&
      !hidden &&
      !el.value &&
      el.placeholder
    ) {
      const ph = getComputedStyle(el, '::placeholder');
      const color = parseColor(ph.color);
      const pad =
        (parseFloat(cs.paddingLeft) || 0) +
        (parseFloat(cs.borderLeftWidth) || 0);
      const lh = px(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
      if (color && parseFloat(ph.opacity) > 0)
        kids.push({
          type: 'text',
          fcId: (el.dataset.fcId ||= String(nextId++)),
          name: el.dataset.fcPlaceholder || 'placeholder',
          ...(el.dataset.fcPlaceholder && { prop: el.dataset.fcPlaceholder }),
          x: pad,
          y: round((r.height - lh) / 2),
          width: round(r.width - pad * 2),
          height: lh,
          characters: el.placeholder,
          fontFamily: firstFamily(ph),
          fontStyle: fontStyle(ph),
          fontSize: parseFloat(ph.fontSize),
          lineHeight: lh,
          letterSpacing: px(ph.letterSpacing) ?? 0,
          textAlign: 'left',
          textCase: 'original',
          textDecoration: 'none',
          wrap: false,
          color,
          opacity: 1,
          placeholder: true,
        });
    }

    // Absolutely positioned content placed outside this box isn't clipped by it: it leaves the frame.
    let escaped = [];
    if (clips) {
      escaped = kids.filter(
        (k) =>
          k.esc !== undefined && k.esc !== el && !(k.esc && el.contains(k.esc)),
      );
      if (escaped.length)
        kids.splice(
          0,
          kids.length,
          ...kids.filter((k) => !escaped.includes(k)),
        );
    }
    const lift = (list) =>
      list.map((k) => ({
        ...k,
        x: round(k.x + r.left - parentRect.left),
        y: round(k.y + r.top - parentRect.top),
      }));

    const isHost =
      el.tagName.includes('-') || el.hasAttribute('data-prism-subject');
    // kit: parts of a composable variant (root, slot, optional part, auto layout) stay frames of their own.
    const fc = el.dataset;
    const marked = !!(
      fc.fcRoot !== undefined ||
      fc.fcSlot ||
      fc.fcBool ||
      fc.fcLayout
    );
    // An empty slot element (a plain FAB's label) stays, so the slot exists in every variant.
    const keep =
      (visibleBox(r) || !!fc.fcSlot) &&
      (hasVisual ||
        marked ||
        ((clips || isHost || parseFloat(cs.opacity) < 1) && kids.length > 0) ||
        kids.length > 1);
    if (!keep) {
      // Flatten: re-base the children onto the parent's box.
      // An element without a box of its own passes its stacking position on to what it contains.
      paintOrder();
      const own = paintKey(cs);
      return [
        ...lift(kids).map((k) => ({ ...k, pk: own[0] || own[1] ? own : k.pk })),
        ...lift(escaped),
      ];
    }
    const fid = (el.dataset.fcId ||= String(nextId++));
    const frame = {
      type: 'frame',
      fcId: fid,
      name: layerName(el),
      el,
      x: round(r.left - parentRect.left),
      y: round(r.top - parentRect.top),
      width: round(r.width),
      height: round(r.height),
      opacity: +cs.opacity,
      clip: clips,
      // A native control keeps Chrome's own radius unless the CSS rounds it (Chrome then clips its look to that).
      radius: clippedCorners(
        el,
        r,
        radii(cs, r.width, r.height, scaleOf(el, r)) ??
          (paints.nativeRadius
            ? [0, 1, 2, 3].map(() => paints.nativeRadius)
            : null),
      ),
      ...scalePaints(paints, scaleOf(el, r)),
      children: kids,
    };
    if (isHost && el.hasAttribute('data-prism-subject')) frame.subject = true;
    if (fc.fcRoot !== undefined) frame.composeRoot = true;
    if (fc.fcSlot) frame.slot = fc.fcSlot;
    if (fc.fcBool) frame.bool = fc.fcBool;
    if (fc.fcLayout && JSON.parse(fc.fcLayout).grow) frame.grow = true;
    if (fc.fcLayout && JSON.parse(fc.fcLayout).flow) frame.flow = true;
    // A slot, or a frame the composable layer asks for, gets auto layout even where the browser's layout can't be
    // reproduced exactly (block flow, margins): content put into it has to stack.
    const forced = fc.fcLayout ? JSON.parse(fc.fcLayout) : fc.fcSlot ? {} : null;
    const saved = [...kids];
    // An empty element that grows (`<span class="grow">`, a flex-1 spacer) paints nothing and has no layer, yet it
    // decides where the children after it sit: it is a spacer frame, so the gaps around it are the row's gap.
    if (!forced && /flex/.test(cs.display)) addSpacers(el, kids, r, parentRect, fid);
    const layout = forced
      ? forcedLayout(el, cs, r.width, r.height, kids, forced)
      : verifiedLayout(el, cs, r.width, r.height, kids);
    // Auto layout places children in list order, so only frames without it are re-stacked.
    if (layout) {
      Object.assign(frame, layout);
      // children that take the free room of the row fill it
      if (!forced)
        for (const k of kids)
          if (k.grow)
            k[layout.layout === 'horizontal' ? 'layoutSizingH' : 'layoutSizingV'] = 'fill';
    } else {
      if (!forced) {
        kids.splice(0, kids.length, ...saved);
        if (unmapped) frame.unmappedLayout = unmapped;
      }
      paintOrder();
    }
    frame.pk = paintKey(cs);
    // A rotated box without children (a CSS check mark, a chevron): its own size, turned around its centre.
    const m = /^matrix\(([^)]+)\)$/.exec(cs.transform);
    if (m && !kids.length && el.offsetWidth) {
      const [a, b] = m[1].split(',').map(Number);
      const theta = Math.atan2(b, a);
      if (Math.abs(theta) > 0.01) {
        const k =
          Math.hypot(a, b) *
          (scaleOf(
            el.parentElement ?? el,
            (el.parentElement ?? el).getBoundingClientRect(),
          ) || 1);
        const w = el.offsetWidth * k,
          h = el.offsetHeight * k;
        const cx = r.left + r.width / 2,
          cy = r.top + r.height / 2;
        // FigCraft turns a new layer around its centre, counter-clockwise for positive angles.
        frame.x = round(cx - w / 2 - parentRect.left);
        frame.y = round(cy - h / 2 - parentRect.top);
        frame.width = round(w);
        frame.height = round(h);
        frame.rotation = round((-theta * 180) / Math.PI);
        frame.radius = radii(cs, w, h, k);
      }
    }
    return [frame, ...lift(escaped)];
  }

  function strip(node) {
    delete node.el;
    delete node.pk;
    delete node.esc;
    node.children?.forEach(strip);
    for (const slot of Object.values(node.slots ?? {}))
      slot.children.forEach(strip);
    return node;
  }

  /** Page-space bounds of what the layers paint (clipped frames cut their children off). */
  function bounds(layers, ox, oy, acc) {
    for (const l of layers) {
      const x = ox + l.x,
        y = oy + l.y;
      acc.push([x, y, x + l.width, y + l.height]);
      if (l.children && !l.clip) bounds(l.children, x, y, acc);
    }
    return acc;
  }

  window.__fcSerialize = (input) => {
    // ng-prism wraps a showcase in an anonymous host component; its children are the real roots.
    const roots = input.flatMap((r) =>
      r.tagName === 'NG-COMPONENT' ? [...r.children] : [r],
    );
    roots.forEach(materializePseudos);
    rootSet = new Set(roots);
    const children = roots
      .flatMap((root) => walk(root, { left: 0, top: 0 }))
      .map(strip);
    const b = bounds(children, 0, 0, []);
    if (!b.length) return { width: 0, height: 0, box: null, children: [] };
    const left = Math.min(...b.map((x) => x[0])),
      top = Math.min(...b.map((x) => x[1]));
    const right = Math.max(...b.map((x) => x[2])),
      bottom = Math.max(...b.map((x) => x[3]));
    for (const c of children) {
      c.x = round(c.x - left);
      c.y = round(c.y - top);
    }
    return {
      width: round(right - left),
      height: round(bottom - top),
      box: { x: left, y: top, width: right - left, height: bottom - top },
      children,
    };
  };

  /** Shows the page as it was: the real pseudo-elements again, the measured stand-ins hidden. */
  window.__fcRestore = () => {
    document
      .querySelectorAll('style[data-fc-pseudo-off]')
      .forEach((s) => s.remove());
    // Taken out, not hidden: a hidden span still counts for `:last-child`, and the reference PNG is taken now.
    for (const [span] of pseudoSpans) span.remove();
  };

  /** Colours per serialized element, for the second (dark) pass over the same DOM. */
  window.__fcColors = () => {
    const out = {};
    // The pseudo spans are out of the document after `__fcRestore`; their element is remembered.
    const hostOf = new Map(pseudoSpans);
    const els = [
      ...document.querySelectorAll('[data-fc-id]'),
      ...pseudoSpans.map(([s]) => s).filter((s) => !s.isConnected),
    ];
    for (const el of els) {
      if (!el.dataset.fcId) continue;
      // A materialized pseudo-element holds literal light values; the real pseudo still follows the scheme.
      const pseudo = el.dataset.fcPseudo;
      const cs = pseudo
        ? getComputedStyle(
            hostOf.get(el) ?? el.parentElement,
            pseudo.endsWith('::before') ? '::before' : '::after',
          )
        : getComputedStyle(el);
      const entry = {
        text: parseColor(cs.color),
        fill: parseColor(cs.backgroundColor),
      };
      entry.border = ['Top', 'Right', 'Bottom', 'Left'].map((s) =>
        parseColor(cs[`border${s}Color`]),
      );
      if (el.dataset.fcNative === 'button')
        entry.border = entry.border.map(() => NATIVE_BUTTON_BORDER.dark);
      entry.effects = shadows(cs.boxShadow).map((s) => s.color);
      if (el.tagName === 'svg')
        entry.svg = [el, ...el.querySelectorAll('*')].flatMap((s) => [
          getComputedStyle(s).fill,
          getComputedStyle(s).stroke,
        ]);
      if (el.placeholder)
        entry.placeholder = parseColor(
          getComputedStyle(el, '::placeholder').color,
        );
      out[el.dataset.fcId] = entry;
    }
    return out;
  };

  /** The theme's system tokens, resolved in the current colour scheme. */
  window.__fcTokens = () => {
    const names = new Set();
    for (const sheet of document.styleSheets) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      const visit = (list) => {
        for (const rule of list) {
          if (rule.style)
            for (let i = 0; i < rule.style.length; i++)
              if (rule.style[i].startsWith('--mat-sys-'))
                names.add(rule.style[i]);
          if (rule.cssRules) visit(rule.cssRules);
        }
      };
      visit(rules);
    }
    const probe = document.createElement('div');
    document.body.appendChild(probe);
    const root = getComputedStyle(document.documentElement);
    const out = { colors: {}, raw: {} };
    for (const name of [...names].sort()) {
      const raw = root.getPropertyValue(name).trim();
      out.raw[name] = raw;
      probe.style.color = '';
      probe.style.color = `var(${name})`;
      if (
        /color|light-dark|^#|rgb|hsl|oklch/.test(raw) ||
        /-(primary|secondary|tertiary|error|surface|outline|shadow|scrim|background|inverse)/.test(
          name,
        )
      ) {
        const c = parseColor(getComputedStyle(probe).color);
        if (
          c &&
          !/font|weight|size|line-height|tracking|corner|level|shape/.test(name)
        )
          out.colors[name.slice('--mat-sys-'.length)] = c;
      }
    }
    probe.remove();
    return out;
  };
})();
