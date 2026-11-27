// `playwright` is not a dependency of @rxap/figcraft (it is loaded on demand, see browser.ts), so the part of its
// API the capture uses is declared here structurally. Playwright's own `Page` / `Browser` satisfy these shapes.

export interface PwViewport {
  width: number;
  height: number;
}

export interface PwLocator {
  first(): PwLocator;
  hover(options?: { force?: boolean; timeout?: number }): Promise<void>;
  focus(): Promise<void>;
  click(options?: { force?: boolean; button?: 'left' | 'right' | 'middle'; timeout?: number }): Promise<void>;
  fill(text: string, options?: { timeout?: number }): Promise<void>;
}

export interface PwElementHandle {
  evaluate<R = unknown>(fn: (el: any, arg: any) => R | Promise<R>, arg?: unknown): Promise<R>;
  screenshot(options?: { type?: 'png' | 'jpeg' }): Promise<Buffer>;
}

export interface PwResponse {
  ok(): boolean;
  body(): Promise<Buffer>;
  headers(): Record<string, string>;
}

export interface PwCdpSession {
  send(method: string, params?: Record<string, unknown>): Promise<any>;
  detach(): Promise<void>;
}

export interface PwPage {
  goto(url: string, options?: { waitUntil?: 'domcontentloaded' | 'load'; timeout?: number }): Promise<unknown>;
  waitForSelector(selector: string, options?: { state?: 'attached' | 'visible'; timeout?: number }): Promise<unknown>;
  getAttribute(selector: string, name: string): Promise<string | null>;
  evaluate<R = any>(fn: (arg: any) => R | Promise<R>, arg?: unknown): Promise<R>;
  addStyleTag(options: { content: string }): Promise<unknown>;
  addScriptTag(options: { path: string }): Promise<unknown>;
  addInitScript(fn: () => void): Promise<void>;
  waitForFunction(fn: (arg: any) => unknown, arg?: unknown, options?: { timeout?: number; polling?: number }): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  locator(selector: string): PwLocator;
  $$(selector: string): Promise<PwElementHandle[]>;
  setViewportSize(size: PwViewport): Promise<void>;
  viewportSize(): PwViewport | null;
  screenshot(options: {
    path?: string;
    clip?: { x: number; y: number; width: number; height: number };
    omitBackground?: boolean;
    type?: 'png' | 'jpeg';
  }): Promise<Buffer>;
  mouse: { move(x: number, y: number): Promise<void> };
  clock: { setFixedTime(time: Date | number | string): Promise<void> };
  request: { get(url: string, options?: { timeout?: number }): Promise<PwResponse> };
  context(): { newCDPSession(page: PwPage): Promise<PwCdpSession> };
  on(event: 'pageerror', handler: (error: Error) => void): void;
  on(event: 'console', handler: (message: { type(): string; text(): string }) => void): void;
  on(event: 'response', handler: (response: { url(): string; status(): number; headers(): Record<string, string> }) => void): void;
  on(event: 'requestfailed', handler: (request: { url(): string; failure(): { errorText: string } | null }) => void): void;
  url(): string;
  isClosed(): boolean;
  close(): Promise<void>;
}

export interface PwPageOptions {
  viewport?: PwViewport;
  timezoneId?: string;
  locale?: string;
}

export interface PwBrowser {
  newPage(options?: PwPageOptions): Promise<PwPage>;
  close(): Promise<void>;
}

export interface PwLaunchOptions {
  args?: string[];
  executablePath?: string;
}

export interface PwChromium {
  launch(options?: PwLaunchOptions): Promise<PwBrowser>;
}

export interface PwModule {
  chromium: PwChromium;
}
