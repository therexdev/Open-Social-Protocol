import { expect, it } from "vitest";
import { hostingBase } from "../../hosting-build";
it("normalizes a root or nested hosting folder and rejects ambiguous URL syntax", () => {
  expect(hostingBase()).toBe("/");
  expect(hostingBase("/dev/temp/DB568")).toBe("/dev/temp/DB568/");
  expect(hostingBase("/dev/temp/DB568/")).toBe("/dev/temp/DB568/");
  for (const base of ["./", "//host/", "/../", "/folder?query", "/folder#hash", "/folder name/"]) expect(() => hostingBase(base)).toThrow();
});
