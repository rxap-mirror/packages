export interface BuildExecutorSchema {
  config?: string;
  mode?: 'kit' | 'library' | 'application';
  output?: string;
  only?: string[];
  kit?: string;
  composition?: string;
  publish?: boolean;
  annotations?: boolean;
  keepDesignChanges?: boolean;
  keepScripts?: boolean;
  designDir?: string;
}
