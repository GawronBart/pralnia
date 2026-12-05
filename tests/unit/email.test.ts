import { describe, expect, it } from "vitest";
import { extractIndex, indexToEmail, isStudentEmail } from "@/lib/email";

describe("extractIndex", () => {
  it.each([
    ["123456", "123456"],
    ["s123456", "123456"],
    ["S123456", "123456"],
    ["s123456@student.pg.edu.pl", "123456"],
    [" S123456@Student.PG.edu.pl ", "123456"],
    ["123 456", "123456"],
    ["12a34", "1234"],
  ])("%j -> %j", (raw, index) => {
    expect(extractIndex(raw)).toBe(index);
  });

  it("leaves nothing of a value without digits", () => {
    expect(extractIndex("ktos@gmail.com")).toBe("");
    expect(extractIndex("s")).toBe("");
    expect(extractIndex("")).toBe("");
  });
});

describe("indexToEmail", () => {
  it("builds the student address that the server validates as before", () => {
    expect(indexToEmail("123456")).toBe("s123456@student.pg.edu.pl");
    expect(isStudentEmail(indexToEmail(extractIndex("s123456@student.pg.edu.pl")))).toBe(true);
    // Nothing typed: the address is invalid and the server refuses it.
    expect(isStudentEmail(indexToEmail(""))).toBe(false);
  });
});
