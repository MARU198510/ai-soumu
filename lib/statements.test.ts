import test from "node:test";
import assert from "node:assert/strict";
import { cashFlow, counterpart, profitAndLoss, runningBalance } from "./statements";
import type { AccountType } from "@prisma/client";

const acc = (code: string, name: string) => ({ code, name });
const b = (code: string, name: string, type: AccountType, debit: number, credit: number) => ({ code, name, type, debit, credit });

test("相手科目：消費税は数えず、2つ以上なら諸口", () => {
  const sale = [{ debit: 1100, account: acc("131", "売掛金") }, { debit: 0, account: acc("411", "売上高") }, { debit: 0, account: acc("241", "仮受消費税") }];
  assert.equal(counterpart(sale[0], sale), "売上高");
  assert.equal(counterpart(sale[2], sale), "売掛金");
  const pay = [{ debit: 300, account: acc("611", "給与手当") }, { debit: 0, account: acc("231", "預り金") }, { debit: 0, account: acc("111", "現金預金") }];
  assert.equal(counterpart(pay[0], pay), "諸口");
});

test("残高は繰越から順に計算", () => {
  const r = runningBalance(1000, [{ debit: 500, credit: 0 }, { debit: 0, credit: 200 }], true);
  assert.deepEqual(r.rows.map((x) => x.balance), [1500, 1300]);
  assert.equal(r.closing, 1300);
  assert.equal(runningBalance(1000, [{ debit: 300, credit: 0 }], false).closing, 700);
});

// 出資1000、借入500、備品300を購入、償却60、売上800（売掛200残り）、仕入400（買掛100残り、在庫50残り）、利息10
const period = [
  b("111", "現金預金", "ASSET", 1000 + 500 + 600, 300 + 300 + 10),
  b("131", "売掛金", "ASSET", 800, 600),
  b("141", "商品", "ASSET", 400, 350),
  b("161", "有形固定資産", "ASSET", 300, 60),
  b("211", "買掛金", "LIABILITY", 300, 400),
  b("261", "長期借入金", "LIABILITY", 0, 500),
  b("311", "資本金", "EQUITY", 0, 1000),
  b("411", "売上高", "REVENUE", 0, 800),
  b("511", "売上原価", "EXPENSE", 350, 0),
  b("695", "減価償却費", "EXPENSE", 60, 0),
  b("711", "支払利息", "EXPENSE", 10, 0),
];

test("損益計算書：支払利息は営業利益に入れない", () => {
  const p = profitAndLoss(period);
  assert.deepEqual([p.gross, p.operating, p.net], [450, 390, 380]);
});

test("キャッシュフロー：営業・投資・財務の合計が現金の増減と一致", () => {
  const c = cashFlow(period, 70);
  assert.deepEqual([c.op, c.inv, c.fin], [380 + 60 - 200 - 50 + 100, -300, 1500]);
  assert.equal(c.change, 1490);
  assert.equal(c.closing, 1560);
  assert.ok(c.ok);
});
