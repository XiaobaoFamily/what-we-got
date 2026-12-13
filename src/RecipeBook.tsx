import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, Clock3, Heart, Search, X } from "lucide-react";
import type { Recipe } from "./data/recipes";
import { douyinPicks, matchesRecipe, recipeBook } from "./lib/meals";
import type { InventoryItem } from "./types";

export function RecipeMethod({ recipe }: { recipe: Recipe }) {
  if ("method" in recipe) return <p>{recipe.method}</p>;
  return <div className="recipe-method">
    <strong><Clock3 size={16} />两人份家常版 · 约 {recipe.minutes} 分钟</strong>
    <p><b>主料</b>{recipe.amounts}</p>
    <p><b>辅料</b>{recipe.seasoning}</p>
    <ol>{recipe.steps.map((step) => <li key={step}>{step}</li>)}</ol>
    <a href={`https://www.douyin.com/video/${recipe.videoId}`} target="_blank" rel="noopener noreferrer">
      参考村驴的抖音原作 <ArrowUpRight size={16} />
      {recipe.likesWan && <small>收录时约 {recipe.likesWan} 万赞</small>}
    </a>
  </div>;
}

type Filter = "all" | "ready" | "douyin";

export function RecipeBook({ items, today, onClose }: { items: InventoryItem[]; today: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const book = recipeBook(items, today);
  const groups = {
    all: book,
    ready: book.filter((recipe) => !recipe.missing.length),
    douyin: douyinPicks(book)
  };
  const tabs: [Filter, string][] = [["all", "全部"], ["ready", "主料齐"], ["douyin", "村驴"]];
  const results = groups[filter].filter((recipe) => matchesRecipe(recipe, query));
  useEffect(() => { dialog.current?.showModal(); }, []);

  return <dialog ref={dialog} className="recipe-book" aria-label="菜谱库" onClose={onClose}
    onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
    <div className="recipe-panel">
      <header>
        <div><h2>菜谱库</h2><button className="icon-button" aria-label="关闭菜谱库" onClick={() => dialog.current?.close()}><X size={21} /></button></div>
        <div className="recipe-search">
          <Search size={18} />
          <input type="search" placeholder="搜菜名或食材，如土豆 牛腩" aria-label="搜索菜谱" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        <div role="group" aria-label="菜谱范围">
          {tabs.map(([key, name]) => <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
            {name} {groups[key].length}
          </button>)}
        </div>
        <p>{filter === "douyin" ? "缺主料越少越靠前，缺得一样多按收录时赞数排。" : "按主料名称匹配，分量和调料请对照做法。"}</p>
      </header>
      <div className="recipe-list" key={filter + query}>
        {results.map((recipe) => <details key={recipe.title} name="recipe"
          onToggle={(event) => { if (event.currentTarget.open) event.currentTarget.scrollIntoView({ block: "nearest" }); }}>
          <summary>
            <span><b>{recipe.title}</b>
              {recipe.missing.length
                ? <small>缺 {recipe.missing.join("、")}</small>
                : <small className="ready">主料齐 · {recipe.ingredients.map((item) => item.name).join("、")}</small>}
            </span>
            {"minutes" in recipe && <span className="recipe-time">
              {filter === "douyin" && recipe.likesWan && <span aria-label={`约 ${recipe.likesWan} 万赞`}><Heart size={13} aria-hidden />{recipe.likesWan} 万</span>}
              约 {recipe.minutes} 分
            </span>}
            <ChevronDown size={17} />
          </summary>
          <RecipeMethod recipe={recipe} />
        </details>)}
        {!results.length && <p className="empty-state">{!groups[filter].length ? "暂无主料齐的菜，切换到「全部」看看吧。" : "没有找到菜谱，试试换个食材名。"}</p>}
      </div>
    </div>
  </dialog>;
}
