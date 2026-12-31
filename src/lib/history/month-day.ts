/** A day of the year without a year. 29 February counts, because it exists in some years. */
export interface MonthDay {
  month: number;
  day: number;
}

const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export function toMonthDay(month: number, day: number): MonthDay | null {
  const max = DAYS[month - 1];
  return Number.isInteger(month) && Number.isInteger(day) && max && day >= 1 && day <= max
    ? { month, day }
    : null;
}

/** "10-09" → 9 October. Null for days that do not exist. */
export function parseMonthDay(text: string | null | undefined): MonthDay | null {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(text ?? "");
  return m ? toMonthDay(Number(m[1]), Number(m[2])) : null;
}

export const formatMonthDay = ({ month, day }: MonthDay) => `${day} ${MONTH_NAMES[month - 1]}`;

export const monthDayParam = ({ month, day }: MonthDay) =>
  `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
