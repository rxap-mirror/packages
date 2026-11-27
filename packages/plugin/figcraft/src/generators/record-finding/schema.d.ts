export interface RecordFindingGeneratorSchema {
  project?: string;
  key: string;
  region?: string;
  category: 'override' | 'kit-gap' | 'rendering' | 'fixture';
  why: string;
  set?: string;
  skipFormat?: boolean;
}
