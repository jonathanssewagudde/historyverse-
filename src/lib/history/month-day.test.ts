import { expect, it } from "vitest";

import { formatMonthDay, monthDayParam, parseMonthDay } from "./month-day";

it("reads real days only", () => {
  expect(parseMonthDay("10-09")).toEqual({ month: 10, day: 9 });
  expect(parseMonthDay("02-29")).toEqual({ month: 2, day: 29 });
  for (const bad of ["02-30", "13-01", "04-31", "00-10", "1-0", "x", "", null])
    expect(parseMonthDay(bad)).toBeNull();
});

it("writes them back", () => {
  expect(formatMonthDay({ month: 10, day: 9 })).toBe("9 October");
  expect(monthDayParam({ month: 2, day: 3 })).toBe("02-03");
});
