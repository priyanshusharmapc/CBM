import { afterEach, describe, expect, it } from "vitest";

import { installOperationalManager } from "../../src/ui/operational-manager.js";

const VIEWPORT = Object.freeze({ width: 1280, height: 800 });
const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

interface LayoutBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface MutationRegistration {
  readonly callback: () => void;
  readonly childList: boolean;
  readonly subtree: boolean;
}

class SyntheticResizeObserver {
  readonly observed = new Set<SyntheticElement>();

  constructor(
    readonly callback: (
      entries: Array<{ contentRect: { width: number } }>,
    ) => void,
  ) {}

  observe(element: SyntheticElement): void {
    this.observed.add(element);
    element.resizeObservers.add(this);
  }

  unobserve(element: SyntheticElement): void {
    this.observed.delete(element);
    element.resizeObservers.delete(this);
  }

  disconnect(): void {
    for (const element of this.observed) {
      element.resizeObservers.delete(this);
    }
    this.observed.clear();
  }
}

class SyntheticEvent {
  readonly type: string;
  bubbles: boolean;
  detail: number;
  key: string;

  constructor(
    type: string,
    init: { bubbles?: boolean; detail?: number; key?: string } = {},
  ) {
    this.type = type;
    this.bubbles = init.bubbles ?? false;
    this.detail = init.detail ?? 0;
    this.key = init.key ?? "";
  }

  preventDefault(): void {}

  stopPropagation(): void {}
}

class SyntheticKeyboardEvent extends SyntheticEvent {}

class SyntheticMouseEvent extends SyntheticEvent {}

class SyntheticNode {
  parentNode: SyntheticParent | null = null;
  ownerDocument: SyntheticDocument | null = null;

  get isConnected(): boolean {
    return nodeIsConnected(this);
  }

  contains(other: SyntheticNode): boolean {
    let current: SyntheticNode | SyntheticParent | null = other;
    while (current !== null) {
      if (current === this) {
        return true;
      }
      current = current.parentNode;
    }
    return false;
  }
}

class SyntheticParent extends SyntheticNode {
  readonly children: SyntheticElement[] = [];
  readonly mutationObservers: MutationRegistration[] = [];

  append(...nodes: SyntheticElement[]): void {
    for (const node of nodes) {
      this.insertChild(node);
    }
    notifyChildList(this);
  }

  insertChild(node: SyntheticElement): void {
    if (node.parentNode !== null) {
      node.remove();
    }
    node.parentNode = this;
    node.ownerDocument = this.ownerDocument;
    this.children.push(node);
  }

  removeChild(node: SyntheticElement): void {
    const index = this.children.indexOf(node);
    if (index < 0) {
      return;
    }
    this.children.splice(index, 1);
    node.parentNode = null;
  }
}

class SyntheticClassList {
  constructor(private readonly element: SyntheticElement) {}

  private tokens(): string[] {
    return (this.element.getAttribute("class") ?? "")
      .split(/\s+/u)
      .filter((token) => token.length > 0);
  }

  private write(tokens: readonly string[]): void {
    this.element.setAttribute("class", tokens.join(" "));
  }

  contains(token: string): boolean {
    return this.tokens().includes(token);
  }

  add(...tokens: string[]): void {
    const next = this.tokens();
    for (const token of tokens) {
      if (!next.includes(token)) {
        next.push(token);
      }
    }
    this.write(next);
  }

  remove(...tokens: string[]): void {
    const drop = new Set(tokens);
    this.write(this.tokens().filter((token) => !drop.has(token)));
  }

  toggle(token: string, force?: boolean): boolean {
    const next = force ?? !this.contains(token);
    if (next) {
      this.add(token);
    } else {
      this.remove(token);
    }
    return next;
  }
}

class SyntheticElement extends SyntheticParent {
  readonly resizeObservers = new Set<SyntheticResizeObserver>();
  readonly listeners = new Map<string, Array<(event: SyntheticEvent) => void>>();
  readonly box: LayoutBox = { left: 0, top: 0, width: 0, height: 0 };
  readonly classList: SyntheticClassList;
  readonly dataset: Record<string, string | undefined>;
  readonly style: Record<string, string>;
  tagName: string;
  shadowRoot: SyntheticShadowRoot | null = null;
  scrollTop = 0;
  scrollHeight = 0;
  offsetHeight = 0;
  tabIndex = 0;
  value = "";
  childListCount = 0;

  constructor(tagName: string, documentValue: SyntheticDocument) {
    super();
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = documentValue;
    this.classList = new SyntheticClassList(this);
    const attributes = new Map<string, string>();
    const values = new Map<string, string>();
    this.dataset = new Proxy(
      {},
      {
        get: (_target, key: string | symbol) => {
          if (typeof key !== "string") {
            return undefined;
          }
          const attr = datasetKeyToAttr(key);
          return attributes.has(attr) ? attributes.get(attr) : undefined;
        },
        set: (_target, key: string | symbol, value: unknown) => {
          if (typeof key !== "string") {
            return false;
          }
          attributes.set(datasetKeyToAttr(key), String(value));
          return true;
        },
      },
    );
    this.style = new Proxy(
      {},
      {
        get: (_target, key: string | symbol) => {
          if (typeof key !== "string") {
            return undefined;
          }
          return values.get(key) ?? "";
        },
        set: (_target, key: string | symbol, value: unknown) => {
          if (typeof key !== "string") {
            return false;
          }
          const text = String(value);
          values.set(key, text);
          if (key === "width") {
            const matched = /^(\d+(?:\.\d+)?)px$/u.exec(text);
            if (matched?.[1] !== undefined) {
              const width = Number(matched[1]);
              if (width !== this.box.width) {
                this.box.width = width;
                const observers = [...this.resizeObservers];
                queueMicrotask(() => {
                  for (const observer of observers) {
                    observer.callback([{ contentRect: { width } }]);
                  }
                });
              }
            }
          }
          return true;
        },
      },
    );
    Object.defineProperty(this, "attributes", { value: attributes });
  }

  private attributeMap(): Map<string, string> {
    return (this as unknown as { attributes: Map<string, string> }).attributes;
  }

  get id(): string {
    return this.getAttribute("id") ?? "";
  }

  set id(value: string) {
    this.setAttribute("id", value);
  }

  get className(): string {
    return this.getAttribute("class") ?? "";
  }

  set className(value: string) {
    this.setAttribute("class", value);
  }

  get hidden(): boolean {
    return this.hasAttribute("hidden");
  }

  set hidden(value: boolean) {
    if (value) {
      this.setAttribute("hidden", "");
    } else {
      this.removeAttribute("hidden");
    }
  }

  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }

  set disabled(value: boolean) {
    if (value) {
      this.setAttribute("disabled", "");
    } else {
      this.removeAttribute("disabled");
    }
  }

  get type(): string {
    return this.getAttribute("type") ?? "";
  }

  get parentElement(): SyntheticElement | null {
    return this.parentNode instanceof SyntheticElement ? this.parentNode : null;
  }

  getAttribute(name: string): string | null {
    const key = name.toLowerCase();
    return this.attributeMap().has(key) ? this.attributeMap().get(key) ?? "" : null;
  }

  setAttribute(name: string, value: string): void {
    this.attributeMap().set(name.toLowerCase(), value);
  }

  removeAttribute(name: string): void {
    this.attributeMap().delete(name.toLowerCase());
  }

  hasAttribute(name: string): boolean {
    return this.attributeMap().has(name.toLowerCase());
  }

  getBoundingClientRect(): DOMRect {
    const right = this.box.left + this.box.width;
    const bottom = this.box.top + this.box.height;
    return {
      left: this.box.left,
      top: this.box.top,
      right,
      bottom,
      width: this.box.width,
      height: this.box.height,
      x: this.box.left,
      y: this.box.top,
      toJSON(): Record<string, never> {
        return {};
      },
    } as DOMRect;
  }

  getClientRects(): DOMRectList {
    const length = this.box.width > 0 && this.box.height > 0 ? 1 : 0;
    return { length } as DOMRectList;
  }

  addEventListener(type: string, listener: (event: SyntheticEvent) => void): void {
    const current = this.listeners.get(type) ?? [];
    current.push(listener);
    this.listeners.set(type, current);
  }

  removeEventListener(type: string, listener: (event: SyntheticEvent) => void): void {
    const current = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      current.filter((item) => item !== listener),
    );
  }

  dispatchEvent(event: SyntheticEvent): boolean {
    for (const listener of [...(this.listeners.get(event.type) ?? [])]) {
      listener.call(this, event);
    }
    return true;
  }

  click(): void {
    this.dispatchEvent(new SyntheticMouseEvent("click", { bubbles: true, detail: 0 }));
  }

  focus(_options?: { preventScroll?: boolean }): void {}

  querySelector(selector: string): SyntheticElement | null {
    return queryAll(this, selector)[0] ?? null;
  }

  querySelectorAll(selector: string): SyntheticElement[] {
    return queryAll(this, selector);
  }

  matches(selector: string): boolean {
    return selector.split(",").some((part) => matchesComplex(this, part.trim()));
  }

  closest(selector: string): SyntheticElement | null {
    return closestMatch(this, selector);
  }

  after(...nodes: SyntheticElement[]): void {
    const parent = this.parentNode;
    if (!(parent instanceof SyntheticParent)) {
      return;
    }
    const index = parent.children.indexOf(this);
    if (index < 0) {
      return;
    }
    for (const node of nodes) {
      if (node.parentNode !== null) {
        node.remove();
      }
      node.parentNode = parent;
      node.ownerDocument = this.ownerDocument;
    }
    parent.children.splice(index + 1, 0, ...nodes);
    notifyChildList(parent);
  }

  replaceChildren(...nodes: SyntheticElement[]): void {
    for (const child of [...this.children]) {
      this.removeChild(child);
    }
    this.append(...nodes);
  }

  replaceWith(node: SyntheticElement): void {
    const parent = this.parentNode;
    if (!(parent instanceof SyntheticParent)) {
      return;
    }
    const index = parent.children.indexOf(this);
    if (index < 0) {
      return;
    }
    this.parentNode = null;
    if (node.parentNode !== null) {
      node.remove();
    }
    node.parentNode = parent;
    node.ownerDocument = this.ownerDocument;
    parent.children.splice(index, 1, node);
    notifyChildList(parent);
  }

  remove(): void {
    if (!(this.parentNode instanceof SyntheticParent)) {
      this.parentNode = null;
      return;
    }
    const parent = this.parentNode;
    parent.removeChild(this);
    notifyChildList(parent);
  }

  attachShadow(_init: { mode: string }): SyntheticShadowRoot {
    const shadow = new SyntheticShadowRoot(this);
    this.shadowRoot = shadow;
    return shadow;
  }
}

class SyntheticHTMLElement extends SyntheticElement {}

class SyntheticHTMLButtonElement extends SyntheticHTMLElement {}

class SyntheticHTMLInputElement extends SyntheticHTMLElement {}

class SyntheticShadowRoot extends SyntheticParent {
  constructor(readonly host: SyntheticElement) {
    super();
    this.ownerDocument = host.ownerDocument;
  }

  set innerHTML(value: string) {
    this.children.splice(0, this.children.length);
    parseInto(this, value);
  }

  querySelector(selector: string): SyntheticElement | null {
    return queryAll(this, selector)[0] ?? null;
  }

  querySelectorAll(selector: string): SyntheticElement[] {
    return queryAll(this, selector);
  }

  addEventListener(type: string, listener: (event: SyntheticEvent) => void): void {
    this.host.addEventListener(type, listener);
  }

  removeEventListener(type: string, listener: (event: SyntheticEvent) => void): void {
    this.host.removeEventListener(type, listener);
  }
}

class SyntheticDocument extends SyntheticParent {
  readonly documentElement: SyntheticElement;
  readonly body: SyntheticElement;
  childListCount = 0;
  resizeDispatchCount = 0;

  constructor() {
    super();
    this.ownerDocument = this;
    this.documentElement = new SyntheticHTMLElement("html", this);
    this.documentElement.parentNode = this;
    this.body = new SyntheticHTMLElement("body", this);
    this.documentElement.insertChild(this.body);
  }

  getElementById(id: string): SyntheticElement | null {
    return walkElements(this.documentElement).find((element) => element.id === id) ?? null;
  }

  createElement(tagName: string): SyntheticElement {
    const tag = tagName.toLowerCase();
    if (tag === "button") {
      return new SyntheticHTMLButtonElement(tag, this);
    }
    if (tag === "input") {
      return new SyntheticHTMLInputElement(tag, this);
    }
    return new SyntheticHTMLElement(tag, this);
  }

  querySelector(selector: string): SyntheticElement | null {
    return queryAll(this.documentElement, selector)[0] ?? null;
  }

  querySelectorAll(selector: string): SyntheticElement[] {
    return queryAll(this.documentElement, selector);
  }

  addEventListener(type: string, listener: (event: SyntheticEvent) => void): void {
    this.documentElement.addEventListener(type, listener);
  }

  removeEventListener(type: string, listener: (event: SyntheticEvent) => void): void {
    this.documentElement.removeEventListener(type, listener);
  }
}

class SyntheticWindow {
  innerWidth = VIEWPORT.width;
  innerHeight = VIEWPORT.height;
  readonly document: SyntheticDocument;
  readonly location = { href: "https://chatgpt.com/" };
  readonly navigator = {};
  readonly ResizeObserver = SyntheticResizeObserver;
  resizeDispatchCount = 0;
  private readonly listeners = new Map<string, Array<() => void>>();

  constructor(documentValue: SyntheticDocument) {
    this.document = documentValue;
  }

  addEventListener(type: string, listener: () => void): void {
    const current = this.listeners.get(type) ?? [];
    current.push(listener);
    this.listeners.set(type, current);
  }

  removeEventListener(type: string, listener: () => void): void {
    const current = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      current.filter((item) => item !== listener),
    );
  }

  dispatchEvent(event: SyntheticEvent): boolean {
    if (event.type === "resize") {
      this.resizeDispatchCount += 1;
    }
    for (const listener of [...(this.listeners.get(event.type) ?? [])]) {
      listener();
    }
    return true;
  }

  setTimeout(handler: () => void, timeout?: number): ReturnType<typeof setTimeout> {
    return setTimeout(handler, timeout);
  }

  clearTimeout(handle: ReturnType<typeof setTimeout>): void {
    clearTimeout(handle);
  }
}

class SyntheticMutationObserver {
  constructor(readonly callback: () => void) {}

  observe(target: SyntheticParent, options: { childList?: boolean; subtree?: boolean }): void {
    target.mutationObservers.push({
      callback: this.callback,
      childList: options.childList === true,
      subtree: options.subtree === true,
    });
  }

  disconnect(): void {}
}

const GLOBAL_KEYS = [
  "Element",
  "HTMLElement",
  "HTMLButtonElement",
  "HTMLInputElement",
  "MutationObserver",
  "KeyboardEvent",
  "MouseEvent",
  "Event",
] as const;

const previousGlobals = new Map<string, unknown>();

function installDomGlobals(): void {
  const globals = globalThis as unknown as Record<string, unknown>;
  for (const key of GLOBAL_KEYS) {
    if (!previousGlobals.has(key)) {
      previousGlobals.set(key, globals[key]);
    }
  }
  globals.Element = SyntheticElement;
  globals.HTMLElement = SyntheticHTMLElement;
  globals.HTMLButtonElement = SyntheticHTMLButtonElement;
  globals.HTMLInputElement = SyntheticHTMLInputElement;
  globals.MutationObserver = SyntheticMutationObserver;
  globals.KeyboardEvent = SyntheticKeyboardEvent;
  globals.MouseEvent = SyntheticMouseEvent;
  globals.Event = SyntheticEvent;
}

function restoreDomGlobals(): void {
  const globals = globalThis as unknown as Record<string, unknown>;
  for (const key of GLOBAL_KEYS) {
    const value = previousGlobals.get(key);
    if (value === undefined) {
      delete globals[key];
    } else {
      globals[key] = value;
    }
  }
  previousGlobals.clear();
}

function nodeIsConnected(node: SyntheticNode): boolean {
  let current: SyntheticNode | SyntheticParent | null = node;
  while (current !== null) {
    if (current instanceof SyntheticDocument) {
      return true;
    }
    current = current.parentNode;
  }
  return false;
}

function closestMatch(start: SyntheticElement, selector: string): SyntheticElement | null {
  let current: SyntheticElement | null = start;
  while (current !== null) {
    if (current.matches(selector)) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

function datasetKeyToAttr(key: string): string {
  return `data-${key.replace(/[A-Z]/gu, (char) => `-${char.toLowerCase()}`)}`;
}

function isLightDom(target: SyntheticParent): boolean {
  let current: SyntheticParent | null = target;
  while (current !== null) {
    if (current instanceof SyntheticShadowRoot) {
      return false;
    }
    if (current instanceof SyntheticDocument) {
      return true;
    }
    current = current.parentNode instanceof SyntheticParent ? current.parentNode : null;
  }
  return false;
}

function notifyChildList(target: SyntheticParent): void {
  if (isLightDom(target) && target.ownerDocument !== null) {
    target.ownerDocument.childListCount += 1;
  }
  let current: SyntheticParent | null = target;
  const delivered = new Set<MutationRegistration>();
  while (current !== null) {
    for (const registration of current.mutationObservers) {
      if (!registration.childList || delivered.has(registration)) {
        continue;
      }
      if (current !== target && !registration.subtree) {
        continue;
      }
      delivered.add(registration);
      registration.callback();
    }
    current = current.parentNode instanceof SyntheticParent ? current.parentNode : null;
  }
}

function walkElements(root: SyntheticParent): SyntheticElement[] {
  const found: SyntheticElement[] = [];
  const visit = (node: SyntheticParent): void => {
    for (const child of node.children) {
      found.push(child);
      visit(child);
    }
  };
  visit(root);
  return found;
}

function queryAll(root: SyntheticParent, selector: string): SyntheticElement[] {
  const alternatives = splitList(selector, ",");
  return walkElements(root).filter((element) =>
    alternatives.some((alternative) => matchesComplex(element, alternative)),
  );
}

function splitList(selector: string, separator: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  for (const char of selector) {
    if (char === "[") {
      depth += 1;
    } else if (char === "]") {
      depth -= 1;
    }
    if (char === separator && depth === 0) {
      if (current.trim().length > 0) {
        parts.push(current.trim());
      }
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim().length > 0) {
    parts.push(current.trim());
  }
  return parts;
}

function matchesComplex(element: SyntheticElement, selector: string): boolean {
  const parts = splitList(selector, " ");
  const last = parts[parts.length - 1];
  if (last === undefined || !matchesCompound(element, last)) {
    return false;
  }
  let ancestor = element.parentElement;
  for (let index = parts.length - 2; index >= 0; index -= 1) {
    const expected = parts[index];
    if (expected === undefined) {
      return false;
    }
    while (ancestor !== null && !matchesCompound(ancestor, expected)) {
      ancestor = ancestor.parentElement;
    }
    if (ancestor === null) {
      return false;
    }
    ancestor = ancestor.parentElement;
  }
  return true;
}

function matchesCompound(element: SyntheticElement, compound: string): boolean {
  let index = 0;
  if (/^[a-z]/iu.test(compound)) {
    const matched = /^[a-z][\w-]*/iu.exec(compound);
    const tag = matched?.[0];
    if (tag === undefined || element.tagName.toLowerCase() !== tag.toLowerCase()) {
      return false;
    }
    index = tag.length;
  }
  while (index < compound.length) {
    const char = compound[index];
    if (char === ".") {
      const matched = /^\.([\w-]+)/u.exec(compound.slice(index));
      const token = matched?.[1];
      if (token === undefined || !element.classList.contains(token)) {
        return false;
      }
      index += matched?.[0].length ?? 0;
    } else if (char === "#") {
      const matched = /^#([\w-]+)/u.exec(compound.slice(index));
      const id = matched?.[1];
      if (id === undefined || element.id !== id) {
        return false;
      }
      index += matched?.[0].length ?? 0;
    } else if (char === "[") {
      const end = compound.indexOf("]", index);
      if (end < 0 || !matchesAttribute(element, compound.slice(index + 1, end))) {
        return false;
      }
      index = end + 1;
    } else {
      return false;
    }
  }
  return true;
}

function matchesAttribute(element: SyntheticElement, body: string): boolean {
  const insensitive = /\si$/iu.test(body.trim());
  const expr = insensitive ? body.trim().replace(/\si$/iu, "").trim() : body.trim();
  const starred = /^([\w:-]+)\*="([^"]*)"$/u.exec(expr);
  if (starred?.[1] !== undefined && starred[2] !== undefined) {
    const actual = element.getAttribute(starred[1]) ?? "";
    const expected = starred[2];
    return insensitive
      ? actual.toLowerCase().includes(expected.toLowerCase())
      : actual.includes(expected);
  }
  const exact = /^([\w:-]+)="([^"]*)"$/u.exec(expr);
  if (exact?.[1] !== undefined && exact[2] !== undefined) {
    const actual = element.getAttribute(exact[1]);
    return actual !== null && (insensitive ? actual.toLowerCase() === exact[2].toLowerCase() : actual === exact[2]);
  }
  return /^[\w:-]+$/u.test(expr) && element.hasAttribute(expr);
}

function parseInto(parent: SyntheticParent, html: string): void {
  const documentValue = parent.ownerDocument;
  if (documentValue === null) {
    throw new Error("synthetic DOM parent has no document");
  }
  const stack: SyntheticParent[] = [parent];
  let index = 0;
  while (index < html.length) {
    const start = html.indexOf("<", index);
    if (start < 0) {
      break;
    }
    if (html.startsWith("<!--", start)) {
      const end = html.indexOf("-->", start + 4);
      index = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html.startsWith("</", start)) {
      const matched = /^<\/([\w:-]+)/u.exec(html.slice(start));
      const tag = matched?.[1]?.toLowerCase() ?? "";
      const close = html.indexOf(">", start);
      index = close < 0 ? html.length : close + 1;
      while (stack.length > 1) {
        const top = stack[stack.length - 1];
        stack.pop();
        if (top instanceof SyntheticElement && top.tagName.toLowerCase() === tag) {
          break;
        }
      }
      continue;
    }
    const matched = /^<([\w:-]+)/u.exec(html.slice(start));
    const tag = matched?.[1]?.toLowerCase();
    if (tag === undefined) {
      index = start + 1;
      continue;
    }
    const parsed = parseAttributes(html, start + 1 + tag.length);
    const element = documentValue.createElement(tag);
    for (const [name, value] of parsed.attributes) {
      element.setAttribute(name, value);
    }
    const current = stack[stack.length - 1];
    if (current === undefined) {
      throw new Error("synthetic DOM parser lost its parent");
    }
    current.insertChild(element);
    index = parsed.end;
    if (!parsed.selfClosing && !VOID_TAGS.has(tag)) {
      stack.push(element);
    }
  }
}

function parseAttributes(
  source: string,
  start: number,
): { attributes: Map<string, string>; end: number; selfClosing: boolean } {
  const attributes = new Map<string, string>();
  let index = start;
  while (index < source.length) {
    while (source[index] === " " || source[index] === "\n" || source[index] === "\t" || source[index] === "\r") {
      index += 1;
    }
    if (source[index] === ">") {
      return { attributes, end: index + 1, selfClosing: false };
    }
    if (source[index] === "/" && source[index + 1] === ">") {
      return { attributes, end: index + 2, selfClosing: true };
    }
    const name = /^[\w:-]+/u.exec(source.slice(index));
    if (name?.[0] === undefined) {
      throw new Error(`synthetic DOM attribute parse failed near ${source.slice(index, index + 40)}`);
    }
    index += name[0].length;
    while (source[index] === " ") {
      index += 1;
    }
    if (source[index] !== "=") {
      attributes.set(name[0].toLowerCase(), "");
      continue;
    }
    index += 1;
    while (source[index] === " ") {
      index += 1;
    }
    const quote = source[index];
    if (quote === "\"" || quote === "'") {
      const end = source.indexOf(quote, index + 1);
      if (end < 0) {
        throw new Error("synthetic DOM attribute value is unterminated");
      }
      attributes.set(name[0].toLowerCase(), source.slice(index + 1, end));
      index = end + 1;
      continue;
    }
    const raw = /^[^\s>/]+/u.exec(source.slice(index));
    const value = raw?.[0] ?? "";
    attributes.set(name[0].toLowerCase(), value);
    index += value.length;
  }
  throw new Error("synthetic DOM tag is unterminated");
}

function setLayout(element: SyntheticElement, box: LayoutBox): void {
  element.box.left = box.left;
  element.box.top = box.top;
  element.box.width = box.width;
  element.box.height = box.height;
}

function createSidebar(documentValue: SyntheticDocument, width: number): SyntheticElement {
  const sidebar = documentValue.createElement("aside");
  sidebar.setAttribute("data-testid", "sidebar");
  setLayout(sidebar, { left: 0, top: 0, width, height: VIEWPORT.height });
  return sidebar;
}

async function flush(): Promise<void> {
  for (let index = 0; index < 6; index += 1) {
    await Promise.resolve();
  }
}

function menuOf(host: HTMLElement): HTMLElement {
  const menu = host.shadowRoot?.querySelector<HTMLElement>(".launcher-menu");
  if (menu === null || menu === undefined) {
    throw new Error("launcher menu was not mounted");
  }
  return menu;
}

function mountManager(): {
  documentValue: SyntheticDocument;
  windowValue: SyntheticWindow;
  controller: ReturnType<typeof installOperationalManager>;
  sidebar: SyntheticElement;
} {
  installDomGlobals();
  const documentValue = new SyntheticDocument();
  const windowValue = new SyntheticWindow(documentValue);
  const sidebar = createSidebar(documentValue, 260);
  documentValue.body.append(sidebar);
  const controller = installOperationalManager(
    documentValue as unknown as Document,
    windowValue as unknown as Window,
  );
  return { documentValue, windowValue, controller, sidebar };
}

afterEach(() => {
  restoreDomGlobals();
});

describe("UI-INT-001 open Manager panel follows sidebar size", () => {
  it("updates panel geometry on sidebar width changes without resize or childList mutation, then again after replacement", async () => {
    const { documentValue, windowValue, controller, sidebar } = mountManager();
    controller.open();
    expect(controller.panel.style.left).toBe("260px");
    expect(controller.panel.dataset.preservesSidebar).toBe("true");

    const mutationsBeforeWidth = documentValue.childListCount;
    const resizeBeforeWidth = windowValue.resizeDispatchCount;
    sidebar.style.width = "64px";
    await flush();

    expect(documentValue.childListCount).toBe(mutationsBeforeWidth);
    expect(windowValue.resizeDispatchCount).toBe(resizeBeforeWidth);
    expect(controller.panel.style.left).toBe("64px");
    expect(controller.panel.dataset.preservesSidebar).toBe("true");

    const replacement = createSidebar(documentValue, 220);
    sidebar.replaceWith(replacement);
    await flush();
    expect(controller.panel.style.left).toBe("220px");

    const mutationsBeforeReplacementWidth = documentValue.childListCount;
    const resizeBeforeReplacementWidth = windowValue.resizeDispatchCount;
    replacement.style.width = "80px";
    await flush();

    expect(documentValue.childListCount).toBe(mutationsBeforeReplacementWidth);
    expect(windowValue.resizeDispatchCount).toBe(resizeBeforeReplacementWidth);
    expect(controller.panel.style.left).toBe("80px");
    expect(controller.panel.dataset.preservesSidebar).toBe("true");
    controller.destroy();
  });
});

describe("UI-INT-002 launcher aria-expanded tracks the menu", () => {
  it("toggles the manager on a keyboard click and leaves the menu closed", () => {
    const { controller } = mountManager();
    const menu = menuOf(controller.host);
    expect(menu.hidden).toBe(true);
    expect(controller.panel.hidden).toBe(true);
    expect(controller.launcher.getAttribute("aria-expanded")).toBe("false");

    controller.launcher.dispatchEvent(
      new SyntheticMouseEvent("click", { bubbles: true, detail: 0 }) as unknown as Event,
    );

    expect(menu.hidden).toBe(true);
    expect(controller.panel.hidden).toBe(false);
    expect(controller.isOpen()).toBe(true);
    expect(controller.launcher.getAttribute("aria-expanded")).toBe("true");

    controller.launcher.click();

    expect(menu.hidden).toBe(true);
    expect(controller.panel.hidden).toBe(true);
    expect(controller.launcher.getAttribute("aria-expanded")).toBe("false");
    controller.destroy();
  });

  it("toggles the manager on a pointer click and does not open the menu", () => {
    const { controller } = mountManager();
    const menu = menuOf(controller.host);

    controller.launcher.dispatchEvent(
      new SyntheticMouseEvent("click", { bubbles: true, detail: 1 }) as unknown as Event,
    );

    expect(menu.hidden).toBe(true);
    expect(controller.panel.hidden).toBe(false);
    expect(controller.isOpen()).toBe(true);
    expect(controller.launcher.getAttribute("aria-expanded")).toBe("true");
    controller.destroy();
  });

  it("opens only the menu from the explicit menu control", () => {
    const { controller } = mountManager();
    const menu = menuOf(controller.host);
    const menuButton = controller.host.shadowRoot?.querySelector(".launcher-menu-button");
    expect(menuButton).not.toBeNull();
    menuButton?.dispatchEvent(
      new SyntheticMouseEvent("click", { bubbles: true, detail: 1 }) as unknown as Event,
    );
    expect(menu.hidden).toBe(false);
    expect(controller.panel.hidden).toBe(true);
    expect(controller.isOpen()).toBe(false);
    controller.destroy();
  });

  it("keeps aria-expanded true while the dialog is open even if the menu is closed", () => {
    const { controller } = mountManager();
    const menu = menuOf(controller.host);
    controller.open();
    expect(menu.hidden).toBe(true);
    expect(controller.panel.hidden).toBe(false);
    expect(controller.launcher.getAttribute("aria-expanded")).toBe("true");
    controller.close();
    expect(controller.launcher.getAttribute("aria-expanded")).toBe("false");
    controller.destroy();
  });
});
