export interface CaptureExecutorSchema {
  config?: string;
  prismOutputPath?: string;
  only?: string[];
  viewports?: number[];
  hinting?: 'none' | 'default';
  cacheDir?: string;
  designDir?: string;
  concurrency?: number;
}
