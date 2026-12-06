import { describe, it, expect } from "vitest";
import { parseScaled } from "@/lib/omi";

describe("parseScaled", () => {
  it("converts dollars to exact cents", () => {
    expect(parseScaled("1", 2)).toBe(100);
    expect(parseScaled("1.25", 2)).toBe(125);
    expect(parseScaled("0.07", 2)).toBe(7);
    expect(parseScaled("19.99", 2)).toBe(1999);
    expect(parseScaled("1.", 2)).toBe(100);
  });
  it("converts percent to basis points", () => {
    expect(parseScaled("0.5", 2)).toBe(50);
    expect(parseScaled("10", 2)).toBe(1000);
  });
  it("rejects bad or over-precise input", () => {
    expect(parseScaled("", 2)).toBeNull();
    expect(parseScaled("1.234", 2)).toBeNull();
    expect(parseScaled("-1", 2)).toBeNull();
    expect(parseScaled("1e3", 2)).toBeNull();
    expect(parseScaled("abc", 2)).toBeNull();
  });
});
