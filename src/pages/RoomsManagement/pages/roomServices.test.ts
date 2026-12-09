import { describe, expect, it } from "vitest";
import { toggleRoomService } from "./roomServices";

describe("room service selection", () => {
  it("can select singing and gaming independently", () => {
    expect(toggleRoomService(undefined, "singing", true)).toEqual(["singing"]);
    expect(toggleRoomService(["singing"], "gaming", true)).toEqual(["singing", "gaming"]);
    expect(toggleRoomService(["singing", "gaming"], "singing", false)).toEqual(["gaming"]);
  });

  it("adds and removes board game without changing other services", () => {
    expect(toggleRoomService(["singing", "gaming"], "board-game", true)).toEqual(["singing", "gaming", "board-game"]);
    expect(toggleRoomService(["singing", "board-game"], "board-game", false)).toEqual(["singing"]);
  });
});
