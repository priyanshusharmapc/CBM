export function compareCodeUnitStrings(
  left: string,
  right: string,
): number {
  return left < right
    ? -1
    : left > right
      ? 1
      : 0;
}

function sortJsonValue(
  value: unknown,
  seen: Set<object>,
): unknown {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError(
        "deterministic JSON cannot contain non-finite numbers",
      );
    }
    return value;
  }
  if (
    typeof value === "undefined" ||
    typeof value === "function" ||
    typeof value === "symbol" ||
    typeof value === "bigint"
  ) {
    throw new TypeError(
      "deterministic JSON requires JSON-compatible values",
    );
  }
  if (typeof value !== "object") {
    throw new TypeError(
      "deterministic JSON requires JSON-compatible values",
    );
  }
  if (seen.has(value)) {
    throw new TypeError(
      "deterministic JSON cannot contain cycles",
    );
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((entry) =>
        sortJsonValue(entry, seen),
      );
    }

    const source =
      value as Readonly<Record<string, unknown>>;
    const target = Object.create(
      null,
    ) as Record<string, unknown>;
    const keys = Object.keys(source).sort(
      compareCodeUnitStrings,
    );
    for (const key of keys) {
      const entry = source[key];
      if (entry === undefined) {
        throw new TypeError(
          "deterministic JSON cannot contain undefined values",
        );
      }
      Object.defineProperty(target, key, {
        value: sortJsonValue(entry, seen),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return target;
  } finally {
    seen.delete(value);
  }
}

export function sortDeterministicJsonValue(
  value: unknown,
): unknown {
  return sortJsonValue(
    value,
    new Set<object>(),
  );
}

export function stringifyDeterministicJson(
  value: unknown,
  space?: string | number,
): string {
  const serialized = JSON.stringify(
    sortDeterministicJsonValue(value),
    null,
    space,
  );
  if (serialized === undefined) {
    throw new TypeError(
      "deterministic JSON requires a serializable root value",
    );
  }
  return serialized;
}

export function deterministicJsonEquivalent(
  left: unknown,
  right: unknown,
): boolean {
  return (
    stringifyDeterministicJson(left) ===
    stringifyDeterministicJson(right)
  );
}
