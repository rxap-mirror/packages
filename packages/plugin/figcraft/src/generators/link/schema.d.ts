export interface LinkGeneratorSchema {
  project?: string;
  screen: string;
  on?: string;
  layer?: string;
  to?: string;
  back?: boolean;
  url?: string;
  stay?: boolean;
  effect?: string;
  why?: string;
  exact?: boolean;
  nth?: number;
  viewport?: string;
  skipFormat?: boolean;
}
