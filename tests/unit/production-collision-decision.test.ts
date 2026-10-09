import {
  describe,
  expect,
  it,
} from "vitest";

import {
  createProductionCollisionDecisionUi,
} from "../../src/ui/production-collision-decision.js";
import type {
  ProductionCollisionDecisionRequest,
} from "../../src/application/production-canonical-engine.js";
import type {
  OperationalManagerController,
} from "../../src/ui/operational-manager.js";

class FakeElement {
  readonly tagName: string;
  readonly dataset: Record<string, string> = {};
  readonly children: FakeElement[] = [];
  readonly attributes = new Map<string, string>();
  className = "";
  textContent: string | null = null;
  type = "";
  removed = false;
  focused = false;

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  setAttribute(
    name: string,
    value: string,
  ): void {
    this.attributes.set(name, value);
  }

  append(...nodes: FakeElement[]): void {
    this.children.push(...nodes);
  }

  remove(): void {
    this.removed = true;
  }

  focus(): void {
    this.focused = true;
  }

  addEventListener(
    _type: string,
    _listener: unknown,
    _options?: unknown,
  ): void {}

  querySelector<T>(
    selector: string,
  ): T | null {
    if (selector === "button") {
      const button =
        this.find(
          (node) =>
            node.tagName === "button",
        );
      return (
        button === null
          ? null
          : (button as unknown as T)
      );
    }
    if (
      selector.startsWith("style[")
    ) {
      const style =
        this.find(
          (node) =>
            node.tagName === "style",
        );
      return (
        style === null
          ? null
          : (style as unknown as T)
      );
    }
    return null;
  }

  find(
    predicate:
      (node: FakeElement) => boolean,
  ): FakeElement | null {
    for (const child of this.children) {
      if (predicate(child)) {
        return child;
      }
      const nested =
        child.find(predicate);
      if (nested !== null) {
        return nested;
      }
    }
    return null;
  }
}

function fixture() {
  const shadow = new FakeElement(
    "shadow-root",
  );
  const documentValue = {
    createElement(tagName: string) {
      return new FakeElement(tagName);
    },
  };
  const host = {
    shadowRoot:
      shadow as unknown as ShadowRoot,
    ownerDocument:
      documentValue as unknown as Document,
  };
  const manager = {
    host:
      host as unknown as HTMLElement,
  } as unknown as OperationalManagerController;

  let timerId = 0;
  const windowValue = {
    setTimeout(
      _callback: TimerHandler,
      _milliseconds?: number,
    ) {
      timerId += 1;
      return timerId;
    },
    clearTimeout(
      _id?: number,
    ) {},
    setInterval(
      _callback: TimerHandler,
      _milliseconds?: number,
    ) {
      timerId += 1;
      return timerId;
    },
    clearInterval(
      _id?: number,
    ) {},
  } as unknown as Window;

  const now = Date.now();
  const request = {
    objectKind:
      "conversation",
    displayName:
      "Collision Candidate",
    window: {
      requestedPath:
        "General/Collision Candidate",
      safeChoices: [
        {
          versionNumber: 1,
          relativePath:
            "General/Collision Candidate (Version 1)",
        },
      ],
      openedAtMs: now,
      expiresAtMs:
        now + 10_000,
    },
  } as unknown as
    ProductionCollisionDecisionRequest;

  return {
    manager,
    windowValue,
    request,
    shadow,
  };
}

describe(
  "production collision decision teardown",
  () => {
    it(
      "rejects an active decision on destroy instead of converting teardown into timeout fallback",
      async () => {
        const {
          manager,
          windowValue,
          request,
          shadow,
        } = fixture();
        const controller =
          createProductionCollisionDecisionUi(
            manager,
            windowValue,
          );

        const pending =
          controller.port.decide(
            request,
          );
        controller.destroy();

        await expect(
          pending,
        ).rejects.toThrow(
          /collision decision.*cancel|destroy/i,
        );

        const overlay =
          shadow.find(
            (node) =>
              node.className ===
              "cbm-collision-overlay",
          );
        expect(
          overlay?.removed,
        ).toBe(true);

        await expect(
          controller.port.decide(
            request,
          ),
        ).rejects.toThrow(
          /collision decision.*cancel|destroy/i,
        );
      },
    );
  },
);
