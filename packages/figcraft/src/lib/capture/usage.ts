/** What a showcase variant (as the source index reads it) tells about how the component is used. */
export interface UsageVariant {
  template?: string | null;
  inputs?: Record<string, unknown> | null;
  content?: string | null;
}

/**
 * The template a variant stands for: the showcase's own host template, else the selector with the variant's
 * inputs bound and its content projected (`<rxap-x [label]="'Save'">content</rxap-x>`).
 */
export function usage(selector: string | null | undefined, variant: UsageVariant | undefined): string | null {
  if (variant?.template) return variant.template.trim();
  const first = (selector ?? '').split(',')[0].trim();
  if (!first) return null;
  const m = /^([a-z][\w-]*)?((?:\[[^\]]+\])*)$/i.exec(first);
  const tag = m?.[1] ?? 'div';
  const attrs = [...(m?.[2] ?? '').matchAll(/\[([^\]=]+)(?:=([^\]]+))?\]/g)].map((a) => (a[2] ? `${a[1]}=${a[2]}` : a[1]));
  for (const [k, v] of Object.entries(variant?.inputs ?? {})) {
    if (v === null || v === undefined) continue;
    const literal = typeof v === 'string' ? `'${v.replace(/'/g, "\\'")}'` : JSON.stringify(v);
    attrs.push(`[${k}]="${literal.replace(/"/g, '&quot;')}"`);
  }
  const open = `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>`;
  return `${open}${variant?.content ?? ''}</${tag}>`;
}
