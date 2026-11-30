import { pageOf, type VerifyDoc } from './doc';
import type { Finding } from './types';

export interface InstancesInput {
  /** the element selectors of the project's own components (`ed-pdf`): their hosts must be instances */
  selectors: string[];
  /** class name -> element selector: a showcase draws its own component (several times, in a demo page) as layers: that is the set itself */
  selectorOf?: Record<string, string>;
  /** `build-report.json` → `ownInstances.layerCopies`: hosts the build had no set for */
  layerCopies?: string[];
  /** `build-report.json` → `ownInstances.mismatches`: instances of the nearest variant, none fitted */
  mismatches?: string[];
}

/**
 * Own components are instances of their sets (decision 6). `layer-copy`: a layer named like the host of an own
 * component inside a variant is still drawn as layers (always a defect of the build); `instance-mismatch`: no variant
 * fitted the host, the nearest one was instanced.
 */
export function checkInstances(doc: VerifyDoc, input: InstancesInput): Finding[] {
  const findings: Finding[] = [];
  const hosts = new Set(input.selectors);
  if (hosts.size) {
    for (const n of Object.values(doc.nodes)) {
      // a layer inside an instance (`source`) is the main component's own layer, not a copy
      if (n.type !== 'frame' || !hosts.has(n.name) || !n.parent || 'source' in n) continue;
      const parent = doc.nodes[n.parent];
      // the host of the component itself is the root of its variant (or of its set, section, page): only a host nested in
      // other layers of a variant is an embedded component
      if (!parent || ['page', 'section', 'component', 'component_set', 'componentSet'].includes(parent.type)) continue;
      // the set of the component itself: its variant (`<project>/<Class>/<key>`) contains its own host
      let owner: string | undefined;
      for (let a: typeof n | undefined = parent; a && !owner; a = a.parent ? doc.nodes[a.parent] : undefined) {
        const key = a.type === 'component' ? a.plugin_data?.['prismKey'] : undefined;
        if (key) owner = String(key).split('/')[1];
      }
      if (owner && input.selectorOf?.[owner] === n.name) continue;
      const page = pageOf(doc, n.id);
      findings.push({ check: 'instances', item: [page?.name, parent.name, n.name].filter(Boolean).join(' / '), message: `layer-copy: ${n.name} is drawn as layers, not as an instance of its set` });
    }
  }
  // a variant the build derived from a usage (the bridge): the component's showcase has to show that state
  for (const n of Object.values(doc.nodes)) {
    const origin = n.type === 'component' ? n.plugin_data?.['derived'] : undefined;
    if (!origin || !n.parent) continue;
    const set = doc.nodes[n.parent];
    findings.push({ check: 'instances', item: `${set?.name ?? n.name} / ${n.name}`, message: `missing-showcase: add the state used in ${origin} as an @Showcase variant of ${set?.name ?? 'the component'}` });
  }
  for (const m of input.layerCopies ?? []) findings.push({ check: 'instances', item: m, message: 'layer-copy: the embedded component is drawn as layers' });
  for (const m of input.mismatches ?? []) findings.push({ check: 'instances', item: m, message: 'instance-mismatch: no variant of the set fits; the nearest one is instanced with overrides' });
  return findings;
}
