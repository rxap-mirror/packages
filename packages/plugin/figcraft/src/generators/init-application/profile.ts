/** The design profile of an application (`docs/design/figcraft-guidelines.md`), written once from this template. */
export const profileTemplate = (project: string, designFile: string): string => `# FigCraft guidelines

Design profile of \`${project}\`. The design file \`${designFile}\` is generated from the code; this document holds
what the generator cannot know.

## Rules

- **Code is the source.** The design mirrors the code as it is. A correction goes into the code or the \`@Showcase\`,
  never only into the design.
- **Overrides are errors.** CSS that restyles the design system is not drawn; it is listed in
  \`figcraft/material-overrides.md\` and accepted in \`figcraft/overrides.json\` with a reason.
- **Reference first.** Fix the styleguide before the design mirrors it.
- **No dead button.** Every button leads somewhere or states what it does (\`stay\` + effect + why).
- **Edge cases are variants** (\`edgeCase: true\`), never the default.

## Generator

\`\`\`bash
pnpm nx run ${project}:figcraft-build   # capture + build
pnpm nx run ${project}:figcraft-verify
pnpm nx run ${project}:figcraft-changes # what a designer changed in the file
\`\`\`

## Catalogues

\`figcraft/screens.json\` (screens, chains, states, overlays), \`figcraft/prototype.json\` (links),
\`figcraft/overrides.json\` (skip, open, thresholds, accepted findings).

## Thresholds

Defaults in \`figcraft/figcraft.json\` → \`thresholds\`. Never raise one without naming the cause.

## Kit contract

The kit file and its composition are linked as a library; \`figcraft.json\` → \`libraries\` names external ones.

## Kit gaps

Findings caused by the kit are recorded with \`nx g @rxap/plugin-figcraft:record-finding --category kit-gap\`.
`;
