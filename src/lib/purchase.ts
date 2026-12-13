import { normalizeFoodName, type ShelfLifeRule } from "../data/shelfLifeRules.ts";
import type { InventoryItem, StorageZone } from "../types";
import { previousShelfLifeDays, recentNamedItems } from "./inventory.ts";

export const UNIT_OPTIONS = ["件", "包", "盒", "瓶", "罐", "袋", "个", "根", "把", "颗", "块", "只", "条", "份", "斤", "磅", "克", "千克", "毫升", "升"];
const unitAliases: Record<string, string> = { g: "克", kg: "千克", lb: "磅", lbs: "磅", ml: "毫升", l: "升", 公斤: "千克" };
const amountPattern = new RegExp(`^(.+?)\\s*(\\d+(?:\\.\\d+)?)\\s*(${[...UNIT_OPTIONS, ...Object.keys(unitAliases)].join("|")})$`, "i");

export function parsePurchase(input: string) {
  const raw = input.trim();
  const normalized = raw.normalize("NFKC");
  const match = normalized.match(amountPattern)
    ?? normalized.match(/^(.+?)\s+(\d+(?:\.\d+)?)$/)
    ?? normalized.match(/^(.+?[\u3400-\u9fff]|[\u3400-\u9fff])(\d+(?:\.\d+)?)$/);
  if (!match || /[\d.+\-,，、]/.test(match[1].trim().slice(-1))) return { name: raw };
  const unit = match[3];
  return { name: match[1].trim(), quantity: match[2], unit: unitAliases[unit?.toLowerCase()] ?? unit };
}

// Use exact names for automatic dates. In particular, an egg roll is not a raw egg.
function matchingRules(name: string, rules: ShelfLifeRule[]) {
  const exact = (value: string) => rules.filter((rule) =>
    [rule.name, ...rule.aliases].some((entry) => normalizeFoodName(entry) === value));
  const key = normalizeFoodName(name);
  if (!key) return [];
  const matches = exact(key);
  const plain = key.replace(/^(?:冷冻|冷藏|速冻|冰鲜|有机|新鲜)/, "");
  const candidates = matches.length || !plain ? matches : exact(plain);
  return candidates.sort((a, b) =>
    Number(a.conditions.includes("opened")) - Number(b.conditions.includes("opened"))
    || Number(b.id.startsWith("household:")) - Number(a.id.startsWith("household:")));
}

function defaults(name: string, rule?: ShelfLifeRule): [string, string] {
  if (rule?.category === "pet-food" || /猫粮|猫罐|猫砂|猫条|狗粮|宠物/.test(name)) return ["小宝", /罐/.test(name) ? "罐" : "袋"];
  if (/纸巾|厕纸|洗衣|洗洁|垃圾袋|保鲜膜|洗碗|洗发|沐浴|牙膏/.test(name)) return ["日用品", "件"];
  if (/^(鸡蛋|生鸡蛋|鲜蛋|蛋|带壳鸡蛋)$/.test(name)) return ["蛋类", "个"];
  if (/豆腐$/.test(name)) return ["豆制品", "盒"];
  if (rule?.category === "meat") return ["肉类", "盒"];
  if (rule?.category === "seafood") return ["海鲜", "包"];
  if (rule?.category === "eggs-dairy") return [name.includes("蛋") ? "蛋类" : "乳制品", "盒"];
  if (rule?.category === "prepared" || /水饺|馄饨|汤圆|虾滑|包子/.test(name)) return ["预制菜", "包"];
  if (rule?.category === "pantry") {
    if (/油$|粉$/.test(name) && !/面粉|玉米粉/.test(name)) return ["调味料", "瓶"];
    if (/罐头/.test(name)) return ["预制菜", "罐"];
    if (rule.id === "pantry-nuts") return ["零食", "袋"];
    return ["主食", "袋"];
  }
  if (rule?.category === "produce") {
    if (/果|莓|葡萄|提子|香蕉|柑橘|柠檬|青柠|橘子|橙子|柚子|芭蕉|鳄梨|桑葚|覆盆子/.test(name)) return ["瓜果", /莓|葡萄|提子/.test(name) ? "盒" : "个"];
    if (/菇|豆芽/.test(name)) return ["蔬菜", "盒"];
    if (/黄瓜|青瓜|萝卜/.test(name)) return ["蔬菜", "根"];
    if (/菜|葱|豆苗|芥蓝|菠菜|上海青|罗勒|香草/.test(name) && !/洋葱|菜花/.test(name)) return ["蔬菜", "把"];
    return ["蔬菜", "个"];
  }
  if (/^(豆芽|绿豆芽|雪里蕻)$/.test(name)) return ["蔬菜", "袋"];
  if (/^(丝瓜|鲜竹笋|竹笋|生姜|姜|茄子|西葫芦)$/.test(name)) return ["蔬菜", "根"];
  if (/^(鱼|海鲜|鱿鱼|扇贝|虾肉|鲈鱼)$/.test(name)) return ["海鲜", "包"];
  if (/^(猪肉丝|肉丝|香肠|火腿|鸡腿排)$/.test(name)) return ["肉类", "包"];
  if (/^(酱油|生抽|老抽|醋|料酒|蚝油|芝麻油)$/.test(name)) return ["调味料", "瓶"];
  return ["", "件"];
}

export function purchaseDefaults(input: string, items: InventoryItem[], rules: ShelfLifeRule[], overrides: { zone?: StorageZone; unit?: string } = {}) {
  const name = input.trim();
  const sameName = items.filter((item) => item.name.trim().toLowerCase() === name.toLowerCase());
  const last = recentNamedItems(sameName)[0];
  const candidates = name ? matchingRules(name, rules) : [];
  const [tag, defaultUnit] = defaults(name, candidates[0]);
  const unit = overrides.unit ?? last?.unit ?? defaultUnit;
  const product = recentNamedItems(sameName.filter((item) => item.unit === unit))[0];
  const frozen = /^(冷冻|速冻)|冰淇淋|冰激凌|冻虾|冻鱼/.test(name);
  const zoneHint = frozen ? "frozen" : /^冷藏/.test(name) ? "chilled" : undefined;
  const first = candidates[0];
  const ruleZone = first && (["pantry", "chilled", "frozen"] as const).find((z) => first.storage[z]);
  const fallback = ["蔬菜", "肉类", "海鲜", "蛋类", "乳制品", "豆制品", "预制菜"].includes(tag) ? "chilled" : "pantry";
  const zone = overrides.zone ?? last?.storage_zone ?? zoneHint ?? ruleZone ?? fallback;
  const rule = candidates.find((entry) => entry.storage[zone]);
  const guidance = rule?.storage[zone];
  const history = previousShelfLifeDays(sameName, name, zone);
  // A new batch is unopened. Opening, cooking and thawing clocks start separately.
  const purchased = guidance?.startFrom === "purchased" && !rule?.conditions.includes("opened");
  // For ripe whole produce, show the assumed start date and let the user adjust it.
  const ripe = guidance?.startFrom === "ripe" && rule?.conditions.includes("ripe");
  const limit = purchased || ripe ? guidance.minDays : null;
  const byRule = limit != null && (history === null || limit <= history || rule?.id.startsWith("household:"));
  const days = byRule ? limit : history;
  const source = byRule ? rule?.id.startsWith("household:") ? "家庭规则" : "内置规则" : history !== null ? "上次记录" : null;
  return {
    zone, unit, product, days, source, guidance, last, assumesRipe: byRule && ripe,
    tags: product?.tags ?? last?.tags ?? (tag ? [tag] : []),
    knownZone: Boolean(last || zoneHint || ruleZone || tag)
  };
}
