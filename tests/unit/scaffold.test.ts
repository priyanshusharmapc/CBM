import { describe, expect, it } from "vitest";

import { getScaffoldState } from "../../src/bootstrap/index.js";
import {
  APP_NAME,
  IMPLEMENTATION_STAGE,
  LIVE_ACQUISITION_ENABLED,
} from "../../src/shared/constants.js";

describe("T001 scaffold", () => {
  it("exposes the expected inert implementation stage", () => {
    const state = getScaffoldState();

    expect(state.name).toBe(APP_NAME);
    expect(state.stage).toBe(IMPLEMENTATION_STAGE);
    expect(state.liveAcquisitionEnabled).toBe(false);
    expect(LIVE_ACQUISITION_ENABLED).toBe(false);
    expect(Object.isFrozen(state)).toBe(true);
  });

  it("does not authorize live acquisition", () => {
    expect(LIVE_ACQUISITION_ENABLED).toBe(false);
  });
});
