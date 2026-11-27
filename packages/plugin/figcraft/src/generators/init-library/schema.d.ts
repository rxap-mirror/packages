export interface InitLibraryGeneratorSchema {
  project?: string;
  projects?: string[];
  designFile?: string;
  pageName?: string;
  group?: string;
  publish?: boolean;
  overwrite?: boolean;
  skipFormat?: boolean;
}
