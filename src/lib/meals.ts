import { normalizeFoodName } from "../data/shelfLifeRules.ts";
import { effectiveExpiry, sortBatches } from "./inventory.ts";
import type { InventoryItem } from "../types";

export function isFood(item: InventoryItem) {
  return !item.tags?.some((tag) => ["小宝", "日用品", "宠物", "猫粮"].includes(tag))
    && !/猫粮|猫罐|猫砂|猫条|狗粮|宠物|猫饭|生骨肉|纸巾|厕纸|洗衣|洗洁|垃圾袋|保鲜膜|洗碗|洗发|沐浴|牙膏/.test(item.name);
}

export function isPast(item: InventoryItem, today: string) {
  const date = effectiveExpiry(item);
  return Boolean(date && date < today);
}

export function groupStock(items: InventoryItem[], today: string) {
  const groups = new Map<string, InventoryItem[]>();
  for (const item of sortBatches(items)) {
    if (Number(item.quantity) <= 0) continue;
    // Separate overdue stock so the amount shown for cooking never includes it.
    const key = JSON.stringify([item.name.trim().toLowerCase(), item.unit, isPast(item, today)]);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return Array.from(groups, ([key, batches]) => ({
    key, batches, first: batches[0], total: batches.reduce((sum, item) => sum + Number(item.quantity), 0)
  }));
}

const eggs = "鸡蛋|蛋|鲜蛋|生鸡蛋";
const tomato = "番茄|西红柿";
const tofu = "豆腐|老豆腐|嫩豆腐|内酯豆腐";
const greens = "小白菜|上海青|青江菜|青菜|油麦菜|生菜|菠菜|芥蓝|菜心|油菜|豆苗";
const cabbage = "白菜|大白菜|娃娃菜";
const beef = "牛肉|牛排|牛肉块|牛里脊|牛肉片|肥牛|牛肉丝";
const pork = "猪肉|猪肉丝|里脊|猪里脊|梅花肉|猪梅花肉|肉丝|五花肉|猪五花";
const mince = "肉末|猪肉末|肉馅|猪肉馅|牛肉馅|猪绞肉|牛绞肉";
const chicken = "鸡胸肉|鸡胸|鸡肉|鸡腿肉|鸡腿";
const shrimp = "虾|鲜虾|虾仁|大虾|去壳虾|明虾";
const mushrooms = "蘑菇|香菇|口蘑|平菇|杏鲍菇|金针菇|蚝菇";
const broccoli = "西蓝花|西兰花|花椰菜|菜花";
const peppers = "青椒|彩椒|甜椒|红椒";
const dishes: [string, string[], string][] = [
  ["番茄炒蛋", [tomato, eggs], "鸡蛋打散炒熟盛出，番茄切块焖出汁，倒回鸡蛋翻匀，加盐收汁。"],
  ["番茄蛋花汤", [tomato, eggs], "番茄切丁煮出酸甜味，沸腾时沿锅边淋入蛋液，蛋花熟透后调味。"],
  ["番茄炖牛腩", [tomato, "牛腩|牛肋条|牛肉块"], "牛肉切块焯水，加番茄和热水，小火炖至软烂。"],
  ["番茄豆腐汤", [tomato, tofu], "番茄切丁煮出汁，下豆腐块，加盐小火煮透。"],
  ["肉末蒸豆腐", [mince, tofu], "豆腐切片铺盘，肉末拌少量生抽摊薄，盖在豆腐上蒸至肉末熟透。"],
  ["白菜炖豆腐", [cabbage, tofu], "先焖白菜梗，加豆腐和少量水，最后放菜叶煮透。"],
  ["白菜炖肉", [cabbage, pork], "猪肉切片，加姜和水煮熟，放白菜焖软，淋少许生抽。"],
  ["鲜菇青菜", [mushrooms, greens], "鲜菇切片加少量水焖熟，放青菜，盖盖焖至断生后调味。"],
  ["鲜菇蒸鸡", [mushrooms, chicken], "鸡肉切小块，用姜丝和生抽拌匀，铺在鲜菇上蒸至中心熟透。"],
  ["鲜菇豆腐煲", [mushrooms, tofu], "鲜菇切片，加水煮开，放入豆腐块和生抽焖煮入味。"],
  ["青椒牛肉", [peppers, beef], "牛肉切薄片，拌少许淀粉和生抽，滑炒至熟，加椒丝炒匀。"],
  ["青椒肉丝", [peppers, pork], "猪肉切丝拌生抽，用少量油炒熟，加入椒丝翻炒。"],
  ["青椒炒蛋", [peppers, eggs], "椒丝加少许油炒软，倒入蛋液，轻推至完全凝固。"],
  ["西兰花虾仁", [broccoli, shrimp], "花菜切小朵焯水，虾去壳炒熟，和花菜一起翻匀调味。"],
  ["花菜炒鸡肉", [broccoli, chicken], "鸡肉切小块，加少许水焖至熟透，放入焯过水的花菜拌炒。"],
  ["花菜炒肉", [broccoli, pork], "肉切片炒熟，加入焯过水的花菜和少许生抽翻匀。"],
  ["虾仁蒸蛋", [shrimp, eggs], "蛋液加温水打匀，放去壳虾仁，盖盘小火蒸至蛋和虾都熟透。"],
  ["丝瓜虾仁汤", ["丝瓜", shrimp], "丝瓜去皮切块，煮软后加入去壳虾仁，煮熟调味。"],
  ["黄瓜炒蛋", ["黄瓜|青瓜", eggs], "黄瓜切片，鸡蛋炒熟后加入黄瓜，快速翻匀。"],
  ["韭菜炒蛋", ["韭菜", eggs], "韭菜切段，和打散的鸡蛋拌匀，小火翻炒至熟。"],
  ["土豆炖牛肉", ["土豆|马铃薯", "牛腩|牛肋条|牛肉块"], "牛肉切块焯水，炖软后加入土豆块，继续焖至软糯。"],
  ["萝卜牛肉汤", ["白萝卜", "牛腩|牛肋条|牛肉块"], "牛肉焯水后加姜炖软，放萝卜块继续煮至透明。"],
  ["土豆焖鸡", ["土豆|马铃薯", chicken], "鸡肉切块，加生抽和水焖煮，再下土豆，焖至鸡肉熟透、土豆软糯。"],
  ["青菜肉丝面", [greens, pork, "面条|挂面"], "猪肉切丝煮熟，放挂面煮软，最后加入青菜烫熟。"],
  ["蛋炒饭", ["米饭|熟米饭|剩饭", eggs], "先将蛋液炒熟，再放米饭炒散，充分加热后调味。"],
  ["清蒸鱼", ["鲈鱼|海鲈鱼|鲷鱼|鳕鱼|龙利鱼|三文鱼"], "鱼肉铺姜丝，水开后上锅，蒸至中心熟透，淋少许生抽。"],
  ["白灼虾", [shrimp], "姜片加水煮开，放入清理好的虾，煮熟后沥水，配蘸汁。"],
  ["清蒸鸡", [chicken], "鸡肉切小块，拌姜丝、盐和少量生抽，铺平后蒸至中心熟透。"],
  ["白灼时蔬", [greens], "菜梗先下锅，再放叶片，焯熟沥水，淋少量生抽和香油。"],
  ["清蒸蛋羹", [eggs], "蛋液加约一倍半温水和少许盐，过滤后盖盘，小火蒸至完全凝固。"]
];

export function mealIdeas(items: InventoryItem[], today: string) {
  const available = sortBatches(items.filter((item) => Number(item.quantity) > 0 && isFood(item) && !isPast(item, today)));
  const names = available.map((item) => normalizeFoodName(item.name).replace(/^(冷冻|冷藏|冰鲜|有机|新鲜)/, ""));
  return dishes.flatMap(([title, needs, method]) => {
    const ingredients: InventoryItem[] = [];
    for (const need of needs) {
      const options = need.split("|");
      const index = names.findIndex((name) => options.includes(name));
      if (index < 0) return [];
      ingredients.push(available[index]);
    }
    const sorted = sortBatches(ingredients);
    return [{ title, ingredients: sorted, method, firstDate: effectiveExpiry(sorted[0]) ?? "9999-12-31" }];
  }).sort((a, b) => a.firstDate.localeCompare(b.firstDate) || b.ingredients.length - a.ingredients.length);
}
