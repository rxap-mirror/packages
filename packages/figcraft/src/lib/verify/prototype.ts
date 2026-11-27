import { ancestors } from '../util/ancestry';
import { clickOf, isClickable } from '../util/clickable';
import { isBackdrop } from './accept';
import { kidsOf, screenFrames, VerifyDoc, VerifyNode } from './doc';
import type { Finding } from './types';

/**
 * Buttons, links and form fields must lead somewhere (a field: to the screen with text in it); checkboxes,
 * toggles and options change state in place. An expansion panel's header opens content the reader then sees: a
 * state to draw, like a button's.
 */
const MUST_CLICK = new Set(['a', 'button', 'mat-form-field', 'mat-select', 'mat-expansion-panel-header', 'summary']);

/**
 * One control: the select or input inside a form field, the switch inside a toggle, the thumb inside a slider
 * need no click of their own.
 */
const ONE_CONTROL = new Set(['mat-form-field', 'mat-select', 'mat-slide-toggle', 'mat-checkbox', 'mat-radio-button', 'mat-slider', 'select']);

/**
 * The prototype of the `Screens` page: on every screen each click sits on a button or link (`isClickable`), and
 * every visible button, link and form field a reader can reach has a click (on an overlay screen: those in the
 * overlay; a screen that moves on by itself, an archive loading, has none). A click on a text or frame leaves
 * the rest of the button dead; a button without one is dead in the presentation. A click that keeps its screen
 * (`stay`) must say why that is what the app does (`outside:` or `same:`); any other leads nowhere and is
 * reported with its reason, until the state it opens is drawn.
 */
export function checkPrototype(doc: VerifyDoc): Finding[] {
  const findings: Finding[] = [];
  const N = doc.nodes;
  /** A disabled button (its kit variant `disabled=true`) does nothing in the app either. */
  const disabled = (n: VerifyNode) => n.type === 'instance' && /(^|, )disabled=true\b/.test(N[n.component as string]?.name ?? '');
  const hidden = (start: VerifyNode) => {
    for (const n of ancestors(N as never, start.id)) if (n.type !== 'page' && (n as VerifyNode).visible === false) return true;
    return false;
  };
  const label = (n: VerifyNode) => {
    const out: string[] = [];
    const walk = (x: VerifyNode) => {
      if (x.visible === false) return;
      if (x.type === 'text') out.push((x.characters ?? '').trim());
      for (const k of kidsOf(doc, x)) walk(k);
    };
    walk(n);
    return out.filter(Boolean).join(' ').slice(0, 60) || n.name;
  };

  const unwired = new Map<string, { route: string; text: string; viewports: string[] }>();
  const nowhere = new Map<string, { route: string; text: string; why: string; viewports: string[] }>();
  const add = <T extends { viewports: string[] }>(m: Map<string, T>, key: string, value: T, viewport: string) => {
    const e = m.get(key) ?? value;
    e.viewports.push(viewport);
    m.set(key, e);
  };

  for (const { route, viewport, frame } of screenFrames(doc)) {
    // An overlay screen: the overlay is the frame's top layer; the page behind it is not reachable.
    const kids = frame.children ?? [];
    // A screen that moves on by itself (a delay on the frame) is covered while it shows: nothing to click.
    const passing = (frame.interactions ?? []).some((i) => i.trigger?.type === 'afterDelay');
    const reachable = passing ? [] : route.includes(' + ') ? kids.slice(-1) : kids;
    const visit = (n: VerifyNode, reach: boolean) => {
      // An overlay's backdrop closes it (prototype.json `backdrop`), as a click beside a dialog does.
      if (n.interactions?.length && !isClickable(n) && !isBackdrop(n.name))
        findings.push({ check: 'prototype', item: `${route} @ ${viewport}`, message: `click on ${n.type} "${label(n)}", not on a button or link` });
      // A click back to its own screen: right only when the app shows this screen again or acts outside it.
      const stay = n.plugin_data?.['stay'];
      if (stay !== undefined && !/^(outside|same):/.test(stay)) {
        const text = label(n);
        const why = stay.replace(/^\w+: /, '');
        add(nowhere, JSON.stringify([route, text, why]), { route, text, why, viewports: [] }, viewport);
      }
      const click = clickOf(n);
      if (reach && click && MUST_CLICK.has(click) && !n.interactions?.length && !hidden(n) && !disabled(n)) {
        const text = label(n);
        add(unwired, JSON.stringify([route, text]), { route, text, viewports: [] }, viewport);
      }
      const inner = reach && !(click && ONE_CONTROL.has(click));
      for (const k of kidsOf(doc, n)) visit(k, inner);
    };
    for (const id of kids) visit(N[id], reachable.includes(id));
  }

  for (const { route, text, why, viewports } of nowhere.values())
    findings.push({ check: 'prototype', item: route, message: `"${text}" leads nowhere: ${why || 'no reason given'} (${[...new Set(viewports)].join(', ')})` });
  for (const { route, text, viewports } of unwired.values())
    findings.push({ check: 'prototype', item: route, message: `"${text}" has no click (${[...new Set(viewports)].join(', ')})` });
  return findings;
}
