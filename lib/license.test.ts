import test from "node:test";
import assert from "node:assert/strict";
import { featureOf, gate, judge } from "./license-rules";
import type { LicensePayload } from "./license-token";
import { ADMIN_NAV } from "./nav";

const NOW = 1_800_000_000_000;
const p = (o: Partial<LicensePayload> = {}): LicensePayload => ({ v: 1, id: "t1", ver: 1, code: "C-0001", name: "テスト", plan: "ライト", status: "active", features: ["pos", "inventory"], limits: { admins: 2, employees: 0, warehouses: 1, ai: 0 }, iat: NOW - 1000, exp: NOW + 1000, ...o });

test("新しいほうのキーで判断し、別の契約のキーは使わない", () => {
  assert.equal(judge(p(), null, NOW).state, "ok");
  assert.equal(judge(p(), p({ iat: NOW, status: "suspended" }), NOW).state, "stopped");
  assert.equal(judge(p(), p({ iat: NOW - 5000, status: "suspended" }), NOW).state, "ok");
  assert.equal(judge(p(), p({ iat: NOW, id: "other", status: "suspended" }), NOW).state, "ok");
  assert.equal(judge(p({ exp: NOW }), null, NOW).state, "stopped");
  assert.equal(judge(null, p(), NOW).state, "invalid");
});

test("停止中は見るだけ。ライセンスの画面はいつでも開ける", () => {
  const l = judge(p({ status: "ended" }), null, NOW);
  assert.equal(gate(l, "/accounting", "GET"), null);
  assert.match(gate(l, "/accounting", "POST")!, /見る・書き出す/);
  assert.equal(gate(l, "/license", "POST"), null);
});

test("プランにない機能だけを止める", () => {
  const l = judge(p(), null, NOW);
  assert.equal(gate(l, "/pos/sales", "POST"), null);
  assert.equal(gate(l, "/invoices/1", "POST"), null);
  assert.equal(gate(l, "/settings", "POST"), null);
  assert.match(gate(l, "/hr/bonus", "GET")!, /人事・給与/);
  assert.match(gate(l, "/api/ai/chat", "POST")!, /AI機能/);
  assert.equal(featureOf("/inventory/plan"), "stockplan");
  assert.equal(featureOf("/inventory"), "inventory");
  assert.equal(gate({ state: "none", reason: "", data: null }, "/hr", "POST"), null);
});

test("メニューのうち、いつでも使えるもの", () => {
  assert.deepEqual(ADMIN_NAV.filter((i) => !featureOf(i.href)).map((i) => i.href), ["/dashboard", "/customers", "/orders", "/invoices", "/accounting", "/me", "/admin/users", "/admin/audit", "/settings", "/license"]);
});
