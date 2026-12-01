export interface InitApplicationGeneratorSchema {
  project?: string;
  prismProject?: string;
  designFile?: string;
  docName?: string;
  rootSelector?: string;
  routes?: string;
  viewports?: number[];
  selectorPrefix?: string;
  skipProfile?: boolean;
  overwrite?: boolean;
  skipFormat?: boolean;
}
