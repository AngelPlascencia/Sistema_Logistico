const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  ts = require("../frontend/node_modules/typescript");
const exportsObject = {};
vm.runInNewContext(
  ts.transpileModule(
    fs.readFileSync(
      require("node:path").join(
        __dirname,
        "../frontend/src/js/ui/calendar-dates.ts",
      ),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
  { exports: exportsObject, Intl, Date },
);
const {
  monthBounds,
  orderedRange,
  monthCells,
  shiftDay,
  shiftMonth,
  todayISO,
} = exportsObject;
test("calendar periods include the correct last day and sort reverse selections", () => {
  for (const [month, last] of [
    ["2024-02", "29"],
    ["2100-02", "28"],
    ["2026-04", "30"],
    ["2026-12", "31"],
  ])
    assert.deepEqual(Array.from(monthBounds(month)), [
      month + "-01",
      month + "-" + last,
    ]);
  assert.deepEqual(Array.from(orderedRange("2027-01-03", "2026-12-29")), [
    "2026-12-29",
    "2027-01-03",
  ]);
});
test("civil date navigation crosses years and leap days without timezone drift", () => {
  assert.equal(shiftDay("2024-02-28", 1), "2024-02-29");
  assert.equal(shiftDay("2026-12-31", 1), "2027-01-01");
  assert.equal(shiftMonth("2026-01-31", -1), "2025-12-01");
  assert.equal(todayISO(new Date(2026, 9, 22, 23, 59)), "2026-10-22");
  assert.equal(shiftDay("0001-01-01", 1), "0001-01-02");
});
test("calendar grid has six complete Monday-first weeks", () => {
  const dates = monthCells("2026-10");
  assert.equal(dates.length, 42);
  assert.equal(dates[0], "2026-09-28");
  assert.equal(dates[41], "2026-11-08");
});
