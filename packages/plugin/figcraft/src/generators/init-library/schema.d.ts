export interface InitLibraryGeneratorSchema {
  project?: string;
  projects?: string[];
  designFile?: string;
  docName?: string;
  pageName?: string;
  group?: string;
  publish?: boolean;
  kit?: string;
  composition?: string;
  overwrite?: boolean;
  skipFormat?: boolean;
}
