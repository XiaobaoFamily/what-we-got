import assert from "node:assert/strict";
import test from "node:test";
import { SHELF_LIFE_RULES as rules, searchOpeningRules } from "../src/data/shelfLifeRules.ts";
import { parsePurchase, purchaseDefaults } from "../src/lib/purchase.ts";
import { isFood, groupStock, mealIdeas } from "../src/lib/meals.ts";

const today = "2026-12-13";
const batch = (name, extras = {}) => ({
  id: name, product_id: name, name, quantity: 1, unit: "个",
  tags: [], storage_zone: "chilled", created_at: today,
  expires_on: null, purchased_on: null, opened_on: null, ...extras
});
const infer = (name, items = [], overrides = {}) => purchaseDefaults(name, items, rules, overrides);

test("one-line entry handles common units, full-width digits, decimals and explicit zero", () => {
  for (const [input, name, quantity, unit] of [
    [" 鸡蛋 １２ 个 ", "鸡蛋", "12", "个"],
    ["鸡胸肉500g", "鸡胸肉", "500", "克"],
    ["草莓 2盒", "草莓", "2", "盒"],
    ["虾仁1.25KG", "虾仁", "1.25", "千克"],
    ["牛奶 500 ml", "牛奶", "500", "毫升"],
    ["三文鱼 2磅", "三文鱼", "2", "磅"],
    ["大白菜3", "大白菜", "3", undefined],
    ["蛋0", "蛋", "0", undefined],
    ["apple juice 1", "apple juice", "1", undefined]
  ]) assert.deepEqual(parsePurchase(input), { name, quantity, unit });
  assert.deepEqual(parsePurchase("维生素B12"), {name:"维生素B12"});
  assert.deepEqual(parsePurchase("草莓"), {name:"草莓"});
});

test("defaults distinguish fruit, meat, staples, household goods and packaging-only products", () => {
  for (const [name, zone, unit, tag, days] of [
    ["鸡蛋", "chilled", "个", "蛋类", 21],
    ["鸡胸肉", "chilled", "盒", "肉类", 1],
    ["冷冻虾仁", "frozen", "包", "海鲜", 180],
    ["牛奶", "chilled", "盒", "乳制品", 7],
    ["豆腐", "chilled", "盒", "豆制品", 7],
    ["草莓", "chilled", "盒", "瓜果", 3],
    ["上海青", "chilled", "把", "蔬菜", 3],
    ["土豆", "pantry", "个", "蔬菜", 14],
    ["大米", "pantry", "袋", "主食", null],
    ["纸巾", "pantry", "件", "日用品", null]
  ]) {
    const draft = infer(name);
    assert.deepEqual([draft.zone, draft.unit, draft.tags[0], draft.days], [zone, unit, tag, days], name);
  }
  assert.equal(infer("西红柿").assumesRipe, true);
  assert.equal(infer("西红柿").days, 2);
  assert.equal(infer("酸奶").days, null, "opening rules must not start on purchase");
  assert.equal(infer("鸡蛋卷").days, null, "partial matches are unsafe");
  assert.equal(infer("虾滑").days, null);
  assert.equal(infer("冷冻鸡胸肉").days, 270);
  assert.equal(infer("神秘食材").knownZone, false);
  assert.equal(searchOpeningRules("豆腐", "chilled", rules)[0].rule.id, "plant-tofu-opened");
});

test("templates supply defaults without supplying stale product IDs across units or expiry across zones", () => {
  const latest = batch("馅饼", {
    id: "template:1", quantity: 0, unit: "包", tags: ["自定义"], storage_zone: "frozen",
    template_shelf_life_days: 18, low_stock_enabled: false
  });
  const other = batch("馅饼", {id:"old", unit: "个", created_at:"2026-09-02", purchased_on:"2026-09-02", expires_on:"2026-09-05"});
  const data = [other, latest];
  const draft = infer(" 馅饼 ", data);
  assert.equal(draft.zone, "frozen");
  assert.equal(draft.unit, "包");
  assert.equal(draft.days, 18);
  assert.deepEqual(draft.tags, ["自定义"]);
  assert.equal(draft.product.low_stock_enabled, false);
  assert.equal(infer("馅饼", data, { zone: "chilled" }).days, 3);
  assert.equal(infer("馅饼", data, { zone: "pantry" }).days, null);
  assert.equal(infer("馅饼", data, { unit: "克" }).product, undefined);
  assert.equal(infer("馅饼", data, { unit: "个" }).product.id, "old");
});

test("household rules win, but opening-only rules and long history cannot overwrite a purchase limit", () => {
  const berries = rules.find((rule) => rule.id === "produce-berries");
  const override = { ...berries, id: "household:berries",
    storage: { chilled: { ...berries.storage.chilled, minDays: 2, maxDays: 3 } } };
  const history = [batch("草莓", { purchased_on: "2026-12-06", expires_on: today })];
  assert.equal(purchaseDefaults("草莓", history, [...rules, override]).days, 2);
  assert.equal(infer("草莓", history).days, 3);
  assert.equal(infer("草莓", history, {zone: "frozen"}).days, 240);
  assert.equal(infer("草莓", history, {zone: "pantry"}).days, null);
  assert.equal(infer("奶茶", [batch("奶茶", { template_shelf_life_days: 0 })]).days, 0);
});

test("stock groups keep units and overdue batches separate, ordered by first effective date", () => {
  const rows = [
    batch("牛奶", { id: "a", unit: "盒", quantity: 2, expires_on: "2026-12-21" }),
    batch("牛奶", { id: "b", unit: "盒", quantity: 0.5, opened_on: "2026-12-12", opened_days: 1 }),
    batch("牛奶", { id: "c", unit: "盒", quantity: 4, opened_on: "2026-12-10", opened_days: 2 }),
    batch("牛奶", { id: "d", unit: "升" }),
    batch("鸡蛋", { quantity: 0 })
  ];
  const groups = groupStock(rows, today);
  assert.deepEqual(groups.map((g) => [g.first.id, g.total, g.batches.length]), [["c",4,1], ["b",2.5,2], ["d",1,1]]);
  assert.equal(rows[0].quantity, 2);
});

test("meal ideas only use available stock, rank by deadline, and respect aliases and opening dates", () => {
  const eggs = batch("鸡蛋");
  const tomato = batch("西红柿", {expires_on: today});
  const shrimp = batch("冷冻虾仁", {expires_on: "2026-12-17"});
  const before = [eggs, tomato, shrimp];
  assert.equal(mealIdeas(before, today)[0].title, "番茄炒蛋");
  assert.equal(mealIdeas(before, "2026-12-14")[0].title, "虾仁蒸蛋");
  assert.equal(mealIdeas([eggs, {...tomato, opened_on:"2026-12-10",opened_days:2}], today)[0].title, "清蒸蛋羹");
  for (const bad of [{quantity:0}, {expires_on:"2026-12-12"}, {tags:["小宝"]}, {tags:["日用品"]}]) {
    assert.equal(mealIdeas([{...eggs,...bad},tomato], today).length, 0);
  }
  assert.equal(isFood(batch("猫罐头")), false);
  assert.equal(isFood(batch("纸巾")), false);
  assert.deepEqual(mealIdeas([batch("鸡蛋卷"), tomato], today), []);
  assert.deepEqual(mealIdeas([], today), []);
});
