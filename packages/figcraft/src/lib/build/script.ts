import { Script, type StepRef } from '../io/figcraft-cli';
import type { HelperArea, PageSpec, SvgJob } from './types';

/** A script of the build: the steps plus what the build remembers about the layers they create. */
export class BuildScript extends Script {
  /** imported svg layers, whose colours are bound after the node ids are known */
  readonly svgs: SvgJob[] = [];
  /** texts of own instances to override: the instance, the text the variant shows, the text the usage shows, the position among the layers whose text contains it */
  readonly ownTexts: { ref: string; from: string; to: string; nth: number }[] = [];
  /** pictures of own instances to override: the instance, the layer name, its position among those whose name contains it, the stored file, the fit */
  readonly ownPictures: { ref: string; name: string; nth: number; file: string; fit?: string }[] = [];
  /** texts of kit instances inside own instances to set as properties: the own instance, the name of the kit instance, its position among those whose name contains it */
  readonly ownProps: { ref: string; name: string; nth: number; properties: Record<string, string>; iconColors?: Record<string, unknown>; size?: { width: number; height: number } }[] = [];
  /** the kit components already imported in this script, by name */
  readonly kitComponents = new Map<string, StepRef>();
  /** the page the script draws */
  page?: PageSpec;
  /** helper components for slot content (set by the page that has them) */
  helpers?: HelperArea;
  /** per-mode data the follow-up modes keep next to the steps (screen frames, prototype links) */
  readonly data: Record<string, unknown> = {};
}
