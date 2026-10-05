import { describe, expect, it } from "vitest";

import { getScaffoldState } from "../../src/bootstrap/index.js";
import {
  APP_NAME,
  IMPLEMENTATION_STAGE,
  LIVE_ACQUISITION_ENABLED,
} from "../../src/shared/constants.js";

describe("T001 scaffold", () => {
  it("exposes the live-backup restoration implementation stage", () => {
    const state = getScaffoldState();

    expect(state.name).toBe(APP_NAME);
    expect(state.stage).toBe(IMPLEMENTATION_STAGE);
    expect(state.liveAcquisitionEnabled).toBe(true);
    expect(LIVE_ACQUISITION_ENABLED).toBe(true);
    expect(Object.isFrozen(state)).toBe(true);
  });

  it("marks live acquisition implemented while readiness remains separately gated", () => {
    expect(IMPLEMENTATION_STAGE).toBe(
      "live-backup-restoration-in-progress",
    );
    expect(LIVE_ACQUISITION_ENABLED).toBe(true);
  });
});
