export const VIEW_AS_PARAM = '__cavuno_view_as';
export const VIEW_AS_HEADER = 'x-cavuno-editor-scenario';

const candidates = [
  'candidate-new',
  'candidate-complete',
  'candidate-premium',
] as const;
const employers = ['employer-new', 'employer-admin'] as const;
export type Sample = (typeof candidates)[number] | (typeof employers)[number];
type Scenario = 'guest' | Sample;
export type ViewAs = { scenario: Scenario; scenarios: Scenario[] };

export function enabledScenarios(features: {
  candidates: boolean;
  employers: boolean;
}): Scenario[] {
  return [
    'guest',
    ...(features.candidates ? candidates : []),
    ...(features.employers ? employers : []),
  ];
}

export function sampleFrom(
  value: string | null | undefined,
): Sample | undefined {
  return [...candidates, ...employers].find((id) => id === value);
}
