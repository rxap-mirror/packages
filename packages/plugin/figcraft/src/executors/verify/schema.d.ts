export interface VerifyExecutorSchema {
  config?: string;
  checks?: ('coverage' | 'visual' | 'layout' | 'prototype' | 'tiers' | 'references')[];
  modes?: ('light' | 'dark')[];
  report?: string;
  kitName?: string;
}
