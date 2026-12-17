// Automatic placement: random free slots from confirmed occupancy, shuffle exclusions, and the
// taken-branch suggestion state that must be confirmed before Buy is enabled again.
import { describe, expect, it } from "vitest";
import { freeSlotCount, placementState, randomFreeSlot, SLOT_COUNT } from "../src/ui/placement";

const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]; };

describe("randomFreeSlot", () => {
  it("never returns an occupied slot", () => {
    const occupied = new Set(Array.from({ length: 9000 }, (_, i) => i));
    for (let i = 0; i < 500; i++) {
      const s = randomFreeSlot(occupied)!;
      expect(s).toBeGreaterThanOrEqual(9000);
      expect(s).toBeLessThan(SLOT_COUNT);
    }
  });
  it("skips excluded slots, so Shuffle always moves", () => {
    const rng = seq(0.1234, 0.5);
    expect(randomFreeSlot(new Set(), { rng })).toBe(1234);
    expect(randomFreeSlot(new Set(), { exclude: [1234, null], rng: seq(0.1234, 0.5) })).toBe(5000);
  });
  it("finds the last free slot on a full tree by listing, not by luck", () => {
    const occupied = new Set(Array.from({ length: SLOT_COUNT }, (_, i) => i).filter((i) => i !== 4321));
    expect(randomFreeSlot(occupied, { rng: () => 0 })).toBe(4321);
    expect(randomFreeSlot(occupied, { exclude: [4321] })).toBeNull();
  });
  it("returns null when every branch is taken", () => {
    const occupied = new Set(Array.from({ length: SLOT_COUNT }, (_, i) => i));
    expect(randomFreeSlot(occupied)).toBeNull();
    expect(freeSlotCount(occupied)).toBe(0);
  });
  it("stays inside 0-9999 even when the generator returns its upper bound", () => {
    expect(randomFreeSlot(new Set(), { rng: () => 0.99999999999 })).toBe(9999);
  });
});

describe("placementState", () => {
  const occupied = new Set([5, 6]);
  it("waits for chain data before choosing", () => {
    expect(placementState({ ready: false, slot: null, occupied, suggestion: null })).toEqual({ status: "loading" });
  });
  it("reports a free draft slot", () => {
    expect(placementState({ ready: true, slot: 7, occupied, suggestion: null })).toEqual({ status: "free", slot: 7 });
  });
  it("marks a taken draft slot with its suggestion", () => {
    expect(placementState({ ready: true, slot: 5, occupied, suggestion: 42 })).toEqual({ status: "taken", slot: 5, suggestion: 42 });
  });
  it("distinguishes no choice from a full tree", () => {
    expect(placementState({ ready: true, slot: null, occupied, suggestion: null })).toEqual({ status: "none" });
    const full = new Set(Array.from({ length: SLOT_COUNT }, (_, i) => i));
    expect(placementState({ ready: true, slot: null, occupied: full, suggestion: null })).toEqual({ status: "full" });
  });
});
