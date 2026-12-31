import assert from "node:assert/strict";
import { test } from "node:test";
import { parseJpDate } from "./jp-date";

test("請求書の日付を YYYY-MM-DD に直す", () => {
  const cases: [string, string][] = [
    ["2026-12-20", "2026-12-20"], ["2026 年 12 月 20 日", "2026-12-20"], ["2026/1/5", "2026-01-05"], ["令和9年1月31日", "2027-01-31"],
    ["R8.12.20", "2026-12-20"], ["令和元年10月1日", "2019-10-01"], ["平成31年4月30日", "2019-04-30"], ["２０２６年１２月２０日（日）", "2026-12-20"], ["26.12.20", "2026-12-20"],
    ["", ""], ["月末締め翌月末", ""], ["2026-02-30", ""],
  ];
  for (const [a, b] of cases) assert.equal(parseJpDate(a), b, a);
});
