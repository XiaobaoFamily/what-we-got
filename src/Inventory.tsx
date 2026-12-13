import { useEffect, useState } from "react";
import { BookOpen, ChefHat, ChevronDown, Copy, Minus, Pencil, Plus, Search, Shuffle, SlidersHorizontal, Trash2, X } from "lucide-react";
import { RecipeBook, RecipeMethod } from "./RecipeBook";
import { groupStock, isFood, isPast, mealIdeas } from "./lib/meals";
import { effectiveExpiry, sortBatches } from "./lib/inventory";
import { formatDate, formatQuantity, todayDateValue, ZONES } from "./stockDisplay";
import type { InventoryItem, StorageZone } from "./types";

function MealPrompt({ usableItems }: { usableItems: InventoryItem[] }) {
  const [copyMessage, setCopyMessage] = useState("");
  const [manualPrompt, setManualPrompt] = useState("");
  const [extraIngredientIds, setExtraIngredientIds] = useState<string[]>([]);
  const isMainIngredient = (item: InventoryItem) => item.tags?.some((tag) => ["蔬菜", "肉类", "海鲜", "豆制品", "蛋类"].includes(tag));
  const extraOptions = usableItems.filter((item) => !isMainIngredient(item));
  const selectedExtras = extraOptions.filter((item) => extraIngredientIds.includes(item.id));
  async function copyMealPrompt() {
    const available = usableItems.filter((item) => isMainIngredient(item) || extraIngredientIds.includes(item.id));
    if (!available.length) {
      setCopyMessage("暂无可用食材，请检查库存标签或选择其他食材。");
      setManualPrompt("");
      return;
    }
    const categories = ["蔬菜", "肉类", "海鲜", "豆制品", "蛋类"].filter((tag) => available.some((item) => item.tags?.includes(tag)));
    const groups = new Map<string, string[]>();
    for (const item of available) {
      const category = categories.find((tag) => item.tags?.includes(tag)) ?? "其他食材";
      const description = `${item.name}（${formatQuantity(item.quantity)} ${item.unit}）`;
      groups.set(category, [...(groups.get(category) ?? []), description]);
    }
    const prompt = [
      "请以下面的食材为主，根据小红书、抖音和下厨房上的中餐热门做法推荐 3 个两人份做饭方案，每个方案 2 道菜，油烟少。调料和辅料自行搭配。列出菜名、用量和简短做法。",
      "至少 1 个方案使用你 memory 中保存的我们家的低油烟菜谱；如果无法读取或没有相关菜谱，请说明，不要编造。",
      "可以额外推荐购买 1–2 样食材来丰富搭配，优先利用现有食材，并单独列出需要购买的食材及用量。",
      ...[...categories, ...(selectedExtras.length ? ["其他食材"] : [])].map((category) => `${category}：${groups.get(category)?.join("；") ?? "暂无"}`)
    ].join("\n\n");
    try {
      await navigator.clipboard.writeText(prompt);
      setManualPrompt("");
      setCopyMessage("已复制，可直接粘贴给 AI。");
    } catch {
      setManualPrompt(prompt);
      setCopyMessage("自动复制失败，请长按下方文字或全选后手动复制。");
    }
  }
  return <div className="meal-copy">
    {extraOptions.length > 0 && <details>
      <summary>添加其他食材{selectedExtras.length ? ` · 已选 ${selectedExtras.length}` : ""}</summary>
      {extraOptions.map((item) => <label key={item.id}>
        <input type="checkbox" checked={extraIngredientIds.includes(item.id)} onChange={(event) => {
          setExtraIngredientIds(event.target.checked ? [...extraIngredientIds, item.id] : extraIngredientIds.filter((id) => id !== item.id));
          setManualPrompt("");
          setCopyMessage("");
        }} />
        {item.name} · {formatQuantity(item.quantity)} {item.unit}
      </label>)}
    </details>}
    <button onClick={copyMealPrompt}><Copy size={15} />复制做饭提示词</button>
    {copyMessage && <small role="status">{copyMessage}</small>}
    {manualPrompt && <textarea aria-label="做饭提示词" readOnly rows={6} value={manualPrompt} onFocus={(event) => event.currentTarget.select()} />}
  </div>;
}

function TodayMeal({ items, today }: { items: InventoryItem[]; today: string }) {
  const [choice, setChoice] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const ideas = mealIdeas(items, today);
  const meal = ideas.length ? ideas[choice % ideas.length] : null;
  const priority = items[0];
  const ingredients = meal?.ingredients ?? (priority ? [priority] : []);
  const library = <button className="meal-library" aria-haspopup="dialog" onClick={() => setBrowsing(true)}><BookOpen size={16} />菜谱库</button>;
  return <>
    {browsing && <RecipeBook items={items} today={today} onClose={() => setBrowsing(false)} />}
    {!priority ? library : <section className="meal-banner">
      <div className="meal-front">
        <img src={`${import.meta.env.BASE_URL}kitchen.svg`} alt="" />
        <div className="meal-kicker"><ChefHat size={17} />今天吃什么{library}</div>
        <h1>{meal?.title ?? `先看看${priority.name}`}</h1>
        <div className="meal-ingredients">{ingredients.map((item) =>
          <span key={item.id}>{item.name} {formatQuantity(item.quantity)}{item.unit}{item.storage_zone === "frozen" && "（冷冻）"}</span>
        )}</div>
        <div className="meal-actions">
          <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "收起" : meal ? "看做法" : "挑选食材"}<ChevronDown className={expanded ? "turned" : ""} size={15} /></button>
          {ideas.length > 1 && <button onClick={() => setChoice((value) => value + 1)}><Shuffle size={15} />换一道</button>}
        </div>
      </div>
      {expanded && <div className="meal-method">
        {meal && <RecipeMethod recipe={meal} />}
        <MealPrompt usableItems={items} />
      </div>}
    </section>}
  </>;
}

type Actions = {
  onChangeQuantity: (item: InventoryItem, delta: number) => void;
  onSetQuantity: (item: InventoryItem, value: number) => void;
  onEdit: (item: InventoryItem) => void;
  onOpen: (item: InventoryItem) => void;
  onDelete: (item: InventoryItem) => void;
};

type View = "food" | "all" | "past";
type Group = ReturnType<typeof groupStock>[number];

export function Inventory({ items, onAdd, ...actions }: Actions & { items: InventoryItem[]; onAdd: () => void }) {
  const [today, setToday] = useState(todayDateValue);
  const [view, setView] = useState<View>("food");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [zone, setZone] = useState<StorageZone | "all">("all");
  const [tags, setTags] = useState<string[]>([]);
  const [openKey, setOpenKey] = useState("");
  useEffect(() => {
    const refresh = () => setToday(todayDateValue());
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, []);

  const stock = sortBatches(items.filter((item) => Number(item.quantity) > 0));
  const past = stock.filter((item) => isPast(item, today));
  const food = stock.filter((item) => isFood(item) && !isPast(item, today));
  const views: [View, string, InventoryItem[]][] = [["food", "食材", food], ["all", "全部", stock], ["past", "已超期", past]];
  const current = views.find(([key]) => key === view)![2];
  const active = zone !== "all" || tags.length > 0;
  const filtered = current.filter((item) =>
    item.name.toLowerCase().includes(query.trim().toLowerCase())
    && (zone === "all" || item.storage_zone === zone)
    && (!tags.length || tags.some((tag) => item.tags?.includes(tag)))
  );
  const groups = groupStock(filtered, today);
  const allTags = Array.from(new Set(current.flatMap((item) => item.tags ?? [])));

  function resetFilters() {
    setZone("all");
    setTags([]);
    setQuery("");
    setFiltering(false);
    setSearching(false);
  }

  return <div className="page pantry-page">
    {!searching && <TodayMeal items={food} today={today} />}
    <div className="stock-toolbar">
      <div role="group" aria-label="库存范围">
        {views.map(([key, label, list]) => <button key={key} aria-pressed={view === key} className={key}
          onClick={() => { setView(key); setZone("all"); setTags([]); setOpenKey(""); }}>
          {label}{key === "past" && list.length > 0 && <span>{list.length}</span>}
        </button>)}
      </div>
      <button className="icon-button" aria-label="搜索库存" aria-expanded={searching} onClick={() => { setSearching(!searching); setQuery(""); }}><Search size={20} /></button>
      <button className={`icon-button ${active ? "has-filters" : ""}`} aria-label="筛选库存" aria-expanded={filtering} onClick={() => setFiltering(!filtering)}><SlidersHorizontal size={19} /></button>
    </div>
    {searching && <div className="stock-query">
      <input autoFocus value={query} type="search" placeholder="搜索当前列表" onChange={(event) => setQuery(event.target.value)} />
      <button className="text-button" onClick={() => { setQuery(""); setSearching(false); }}>取消</button>
    </div>}
    {filtering && <div className="stock-filters">
      <div className="tag-picker">
        {([["all", "全部位置"], ...ZONES.map((entry) => [entry.key, entry.label])] as const).map(([key, label]) =>
          <button key={key} className={zone === key ? "selected" : ""} onClick={() => setZone(key as StorageZone | "all")}>{label}</button>
        )}
      </div>
      <div className="tag-picker">{allTags.map((tag) => <button key={tag} className={tags.includes(tag) ? "selected" : ""}
        onClick={() => setTags(tags.includes(tag) ? tags.filter((value) => value !== tag) : [...tags, tag])}>{tag}</button>)}</div>
      <button className="text-button" onClick={resetFilters}>清除筛选</button>
      <button className="text-button" onClick={() => setFiltering(false)}>查看结果</button>
    </div>}
    {active && !filtering && <button className="filter-summary" onClick={resetFilters}>
      {[ZONES.find((entry) => entry.key === zone)?.label, ...tags].filter(Boolean).join(" · ")} <X size={16} />
    </button>}
    {groups.length ? <div className="stock-list">
      {groups.map((group) => <StockRow group={group} today={today} key={group.key} expanded={group.key === openKey}
        toggle={() => setOpenKey(group.key === openKey ? "" : group.key)} {...actions} />)}
    </div> : <div className="inventory-empty">
      <h2>{active || query ? "没找到符合条件的库存" : view === "past" ? "没有超期的库存" : view === "food" ? "还没有可用的食材" : "还没有库存"}</h2>
      {active || query ? <button className="text-button" onClick={resetFilters}>清除筛选</button> : view !== "past" && <button onClick={onAdd} className="text-button">＋ 记一笔</button>}
    </div>}
  </div>;
}

const icons: [RegExp, string][] = [
  [/鸡蛋|生蛋|鲜蛋/, "🥚"], [/番茄|西红柿/, "🍅"], [/蛋糕/, "🍰"], [/鸡肉|鸡腿|鸡胸|鸡翅/, "🍗"],
  [/虾/, "🦐"], [/鱼|海鲜/, "🐟"], [/猪|牛肉|牛排|羊肉|肉/, "🥩"], [/奶|酸奶/, "🥛"],
  [/黄瓜|青瓜/, "🥒"], [/萝卜/, "🥕"], [/花椰菜|西蓝花|西兰花/, "🥦"], [/洋葱/, "🧅"],
  [/土豆|马铃薯/, "🥔"], [/蘑菇|菇/, "🍄"], [/青椒|彩椒/, "🫑"], [/辣椒/, "🌶️"],
  [/草莓/, "🍓"], [/蓝莓/, "🫐"], [/苹果/, "🍎"], [/香蕉/, "🍌"], [/橙|橘|柑/, "🍊"],
  [/面包|吐司/, "🍞"], [/面条|挂面/, "🍜"], [/米饭|大米/, "🍚"], [/猫粮|猫罐/, "🐾"]
];
const tagIcons: Record<string, string> = { 蔬菜: "🥬", 瓜果: "🍎", 肉类: "🥩", 小宝: "🐾", 预制菜: "🥟", 主食: "🍚", 饮料: "🧃", 调味料: "🧂", 日用品: "🧺", 豆制品: "🫘", 零食: "🍪" };

function StockRow({ group, today, expanded, toggle, ...actions }: Actions & { group: Group; today: string; expanded: boolean; toggle: () => void }) {
  const { batches, first, total } = group;
  const date = effectiveExpiry(first);
  const days = date ? (Date.parse(date) - Date.parse(today)) / 86400000 : null;
  const status = !date || days === null ? "未设日期"
    : days < 0 ? `超期 ${-days} 天`
    : days === 0 ? "今天"
    : days === 1 ? "明天"
    : days < 8 ? `${days} 天后`
    : `${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`;
  const locations = ZONES.filter(({ key }) => batches.some((item) => item.storage_zone === key)).map(({ label }) => label);
  const icon = icons.find(([pattern]) => pattern.test(first.name))?.[1] ?? first.tags?.map((tag) => tagIcons[tag]).find(Boolean) ?? "📦";
  return <article className="stock-row">
    <button className="stock-line" aria-expanded={expanded} onClick={toggle}>
      <span className="food-icon" aria-hidden="true">{icon}</span>
      <span className="stock-name"><strong>{first.name}</strong>
        <small>{locations.join(" / ")}{batches.length > 1 ? ` · ${batches.length} 批` : first.opened_on ? " · 已开封" : ""}</small>
      </span>
      <span className="stock-total">{formatQuantity(total)} <small>{first.unit}</small></span>
      <span className={`stock-date ${days === null ? "undated" : days < 0 ? "past" : days <= 3 ? "soon" : ""}`}>
        {batches.length > 1 && days !== null && days >= 0 ? "最早 " : ""}{status}
      </span>
      <ChevronDown size={16} className={expanded ? "turned" : ""} />
    </button>
    {expanded && batches.map((item) => <Batch key={item.id} item={item} {...actions} />)}
  </article>;
}

function Batch({ item, onChangeQuantity, onSetQuantity, onEdit, onOpen, onDelete }: Actions & { item: InventoryItem }) {
  const [draft, setDraft] = useState(String(item.quantity));
  useEffect(() => setDraft(String(item.quantity)), [item.quantity]);
  const date = effectiveExpiry(item);
  return <div className="stock-batch">
    <strong>{ZONES.find((entry) => entry.key === item.storage_zone)?.label} · {date ? `${formatDate(date)} 提醒` : "未设日期"}</strong>
    <p>{item.purchased_on && `${formatDate(item.purchased_on)} 购买 · `}{item.opened_on ? `${formatDate(item.opened_on)} 开封，${item.opened_days} 天内用完` : "未开封"}</p>
    <p>{item.tags?.length ? `${item.tags.join("、")} · ` : ""}{item.low_stock_enabled ? `剩余 ≤ ${formatQuantity(item.low_stock_threshold)} ${item.unit} 提醒补货` : "不提醒补货"}</p>
    {item.notes && <p className="batch-notes">{item.notes}</p>}
    <div className="batch-tools">
      <div className="quantity-control large">
        <button aria-label="减少一个单位" onClick={() => onChangeQuantity(item, -1)}><Minus size={16} /></button>
        <div className="quantity-input-wrap">
          <input type="number" inputMode="decimal" min="0" step="0.01" value={draft} aria-label={`直接设置 ${item.name} 的数量`}
            onFocus={(e) => e.target.select()} onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") { e.currentTarget.value = String(item.quantity); e.currentTarget.blur(); }
            }}
            onBlur={(e) => {
              const value = e.target.valueAsNumber;
              if (Number.isFinite(value) && e.target.validity.valid && value !== Number(item.quantity)) onSetQuantity(item, value);
              else setDraft(String(item.quantity));
            }} />
          <small>{item.unit}</small>
        </div>
        <button aria-label="增加一个单位" onClick={() => onChangeQuantity(item, 1)}><Plus size={16} /></button>
      </div>
      {!item.opened_on && <button className="text-button" onClick={() => onOpen(item)}>开封</button>}
      <button className="icon-button" onClick={() => onEdit(item)} aria-label={`编辑 ${item.name}`}><Pencil size={17} /></button>
      <button className="icon-button" onClick={() => onDelete(item)} aria-label={`删除 ${item.name}`}><Trash2 size={17} /></button>
    </div>
  </div>;
}
