import assert from "node:assert/strict";
import { test } from "node:test";
import { commaNumbers, hasChinese, manNumbers, unknownNumbers } from "./ai-text";

test("AIに渡す大きな数字に桁区切りを付ける", () => {
  assert.equal(commaNumbers('{"a":14000,"b":[-2453800,12.5,999],"c":"2026-12","d":true}'), '{"a":"14,000","b":["-2,453,800",12.5,999],"c":"2026-12","d":true}');
  assert.equal(commaNumbers("壊れたJSON"), "壊れたJSON");
});
test("中国語の混ざりを見つける", () => {
  assert.equal(hasChinese("【重要】お支払いについて（期限已过）"), true);
  assert.equal(hasChinese("発行日から時間が過ぎ、対応・開始・関係・単価・応答・経過の件"), false);
});
test("データに無い数字を見つける", () => {
  const src = ['{"months":[{"month":"2026-12","total":"424,400"},{"month":"2026-11","total":"2,643,800"}],"n":"33,316,942"}'];
  assert.deepEqual(unknownNumbers("今月は 424,400 円、前月は 380,000 円で、44,400 円増えました", src), ["380,000", "44,400"]);
  assert.equal(manNumbers({ safe: 1861234, m: 5 }), '{"safe":"約186万円","m":5}');
  assert.deepEqual(unknownNumbers("安全の目安は約1,860万円、残高は3,332万円", ['{"safe":"約186万円","cash":"約3,332万円"}']), ["1,860万"]);
  assert.deepEqual(unknownNumbers("残高は約 333 万円、安全の目安は 186 万円", ['{"safe":"約186万円","cash":"約3,332万円"}']), ["333万"]);
  assert.deepEqual(unknownNumbers("今月は424,400円、前月は2,643,800円（差 -2,219,400円）。残高は約3,332万円、2026年12月、INV-00029、2025 年、2026-11-02、合計3,068,200円", src), []);
});
