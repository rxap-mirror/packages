export interface UpdateLibraryGeneratorSchema {
  name: string;
  source: string;
  designDir?: string;
  force?: boolean;
  skipFormat?: boolean;
}
