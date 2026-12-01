export interface ScreenGeneratorSchema {
  project?: string;
  route: string;
  label?: string;
  act?: string[];
  chain?: string[];
  group?: string;
  overlay?: string;
  click?: string[];
  level?: string[];
  viewports?: string[];
  edgeCase?: boolean;
  skipFormat?: boolean;
}
