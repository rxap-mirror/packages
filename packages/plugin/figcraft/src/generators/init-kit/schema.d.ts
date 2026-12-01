export interface InitKitGeneratorSchema {
  projects?: string[];
  libraryName: string;
  designFile?: string;
  composition?: string;
  overwrite?: boolean;
  skipFormat?: boolean;
}
