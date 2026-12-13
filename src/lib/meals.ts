import { recipes, type Recipe } from "../data/recipes.ts";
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

export type RecipeMatch = Recipe & {
  ingredients: InventoryItem[];
  missing: string[];
  firstDate: string;
};

export function recipeBook(items: InventoryItem[], today: string): RecipeMatch[] {
  const available = sortBatches(items.filter((item) => Number(item.quantity) > 0 && isFood(item) && !isPast(item, today)));
  const names = available.map((item) => normalizeFoodName(item.name).replace(/^(冷冻|冷藏|冰鲜|有机|新鲜)+/, ""));
  return recipes.map((recipe) => {
    const ingredients: InventoryItem[] = [];
    const missing: string[] = [];
    for (const need of recipe.needs) {
      const options = need.split("|");
      const index = names.findIndex((name) => options.includes(name));
      if (index < 0) missing.push(options[0]);
      else ingredients.push(available[index]);
    }
    const sorted = sortBatches(ingredients);
    const firstDate = (sorted[0] && effectiveExpiry(sorted[0])) ?? "9999-12-31";
    return { ...recipe, ingredients: sorted, missing, firstDate };
  }).sort((a, b) => a.missing.length - b.missing.length
    || a.firstDate.localeCompare(b.firstDate) || b.ingredients.length - a.ingredients.length);
}

export function mealIdeas(items: InventoryItem[], today: string) {
  return recipeBook(items, today).filter((meal) => !meal.missing.length);
}

export function douyinPicks(book: RecipeMatch[]) {
  return book.filter((recipe) => "videoId" in recipe)
    .sort((a, b) => a.missing.length - b.missing.length || (b.likesWan ?? 0) - (a.likesWan ?? 0));
}

export function matchesRecipe(recipe: Recipe, query: string) {
  const terms = [recipe.title, ...recipe.needs];
  if ("videoId" in recipe) terms.push("村驴", recipe.amounts, recipe.seasoning);
  return query.trim().split(/\s+/).every((word) => terms.some((term) => term.includes(normalizeFoodName(word))));
}
