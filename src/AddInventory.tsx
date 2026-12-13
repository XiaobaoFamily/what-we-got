import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Check, ChevronDown, CircleAlert, Minus, Plus, Sparkles } from "lucide-react";
import { type ShelfLifeRule } from "./data/shelfLifeRules";
import { recentNamedItems } from "./lib/inventory";
import { parsePurchase, purchaseDefaults, UNIT_OPTIONS } from "./lib/purchase";
import { DEFAULT_TAGS, ZONES, dateAfterDays, formatDate, todayDateValue } from "./stockDisplay";
import { QuickExpiryOptions } from "./QuickExpiryOptions";
import type { Household, InventoryItem, StorageZone } from "./types";

type Props = {
  client: SupabaseClient;
  household: Household;
  items: InventoryItem[];
  shelfLifeRules: ShelfLifeRule[];
  onSaved: (continueAdding: boolean) => void;
  initialName?: string;
  embedded?: boolean;
  shoppingItemId?: string;
};

type Overrides = {
  zone?: StorageZone;
  unit?: string;
  tags?: string[];
  expiry?: string;
  quantity?: string;
};

export function AddInventory({ client, household, items, shelfLifeRules, onSaved, initialName = "", embedded = false, shoppingItemId }: Props) {
  const nameField = useRef<HTMLInputElement>(null);
  const [compact, setCompact] = useState(false);
  // Safari can shrink the visual viewport without changing CSS viewport units.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    function resize() {
      setCompact(Boolean(viewport && viewport.scale === 1 && viewport.height < 560));
    }
    resize();
    viewport.addEventListener("resize", resize);
    return () => viewport.removeEventListener("resize", resize);
  }, []);
  const [input, setInput] = useState(initialName);
  const [manual, setManual] = useState<Overrides>({});
  const [purchased, setPurchased] = useState(todayDateValue);
  const [start, setStart] = useState<string>();
  const [customTag, setCustomTag] = useState("");
  const [remind, setRemind] = useState(true);
  const [details, setDetails] = useState(false);
  const [savedName, setSavedName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const parsed = parsePurchase(input);
  const name = parsed.name;
  const quantity = manual.quantity ?? parsed.quantity ?? "1";
  const unitOverride = manual.unit ?? parsed.unit;
  const defaults = useMemo(() => purchaseDefaults(name, items, shelfLifeRules, { zone: manual.zone, unit: unitOverride }),
    [name, items, shelfLifeRules, manual.zone, unitOverride]);
  const { product, zone, unit, source, days, guidance } = defaults;
  const tags = product?.tags ?? manual.tags ?? defaults.tags;
  const startDate = start ?? purchased;
  const expiry = manual.expiry ?? (days === null ? "" : dateAfterDays(startDate, days) ?? "");
  const suggestions = useMemo(() => recentNamedItems(items)
    .filter((item) => !name || item.name.toLowerCase().includes(name.toLowerCase()))
    .slice(0, 6), [items, name]);
  const lowStock = product?.low_stock_enabled ?? remind;
  const zoneLabel = ZONES.find((entry) => entry.key === zone)!.label;

  const estimate = manual.expiry !== undefined ? "手动设置"
    : days !== null && expiry ? `${defaults.assumesRipe ? "按已成熟估算" : source} · ${days} 天`
    : !defaults.knownZone && !manual.zone ? "暂按常温记录，可修改"
    : "可按包装填写日期";

  function changeName(value: string) {
    const next = parsePurchase(value);
    if (next.name !== name) {
      setManual({ quantity: next.quantity ? undefined : manual.quantity });
      setCustomTag("");
      setStart(undefined);
    } else if (next.quantity !== parsed.quantity || next.unit !== parsed.unit) {
      setManual({ ...manual, quantity: undefined, unit: undefined });
    }
    setInput(value);
    setError("");
  }

  function addTag() {
    const tag = customTag.trim();
    if (tag && !tags.includes(tag)) setManual({ ...manual, tags: [...tags, tag] });
    setCustomTag("");
  }

  function adjustAmount(nextQuantity: string, nextUnit = unitOverride) {
    // Once the stepper is edited, avoid showing two different amounts for one item.
    if (parsed.quantity) setInput(name);
    setManual({ ...manual, quantity: nextQuantity, unit: nextUnit });
  }

  function step(amount: number) {
    adjustAmount(String(Math.round(Math.max(0, Number(quantity) + amount) * 100) / 100));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!name || name.length > 80 || !Number.isFinite(Number(quantity)) || Number(quantity) <= 0) {
      setError("请填写名称和大于 0 的数量。");
      return;
    }
    const form = event.currentTarget;
    const values = new FormData(form);
    const more = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "more";
    const batch = {
      household_id: household.id,
      product_id: product?.product_id,
      name: product?.name ?? name,
      storage_zone: zone,
      quantity: Number(quantity),
      unit,
      low_stock_enabled: lowStock,
      low_stock_threshold: product?.low_stock_threshold ?? Number(values.get("threshold") ?? 1),
      expires_on: expiry || null,
      purchased_on: purchased || null,
      tags,
      notes: String(values.get("notes") ?? "").trim() || null
    };
    setSaving(true);
    setError("");
    try {
      const result = shoppingItemId
        ? await client.rpc("stock_shopping_item", { shopping_item_id: shoppingItemId, batch })
        : await client.from("inventory_items").insert(batch);
      if (result.error) {
        setError(result.error.message);
        return;
      }
    } catch {
      setError("无法确认是否已保存，请检查网络并核对库存。");
      return;
    } finally {
      setSaving(false);
    }
    if (more) {
      setSavedName(name);
      form.reset();
      setManual({});
      setInput("");
      setDetails(false);
      setRemind(true);
      setCustomTag("");
      setStart(undefined);
      window.scrollTo(0, 0);
      nameField.current?.focus();
    }
    onSaved(more);
  }

  return <div className={embedded ? "embedded-add-page" : "page add-page"} data-compact={compact}>
    {!embedded && <h1>买了什么？</h1>}
    <form className="quick-add" onSubmit={submit}>
      <label>
        <span className="entry-label">名称{savedName && <small role="status">已保存 {savedName}</small>}</span>
        <input aria-label="名称" ref={nameField} name="name" value={input} onChange={(event) => changeName(event.target.value)}
          placeholder="例如 鸡蛋 12个 或 鸡胸肉 500g" autoComplete="off" enterKeyHint="done" maxLength={100} required />
      </label>
      {!embedded && !defaults.last && suggestions.length > 0 &&
        <div className="recent-items" aria-label="最近买过">
          {suggestions.map((item) => <button type="button" key={item.id} onClick={() => changeName(item.name)}>{item.name}</button>)}
        </div>}
      <div className="amount-line">
        <div><label htmlFor="purchase-quantity">数量</label>
          <div className="amount-step">
            <button type="button" disabled={Number(quantity) <= 1} onClick={() => step(-1)} aria-label="减少数量"><Minus size={19} /></button>
            <input id="purchase-quantity" name="quantity" type="number" inputMode="decimal" value={quantity} min="0.01" max="9999999999.99" step="0.01" required
              onFocus={(event) => event.target.select()} onChange={(event) => adjustAmount(event.target.value)} />
            <button type="button" onClick={() => step(1)} aria-label="增加数量"><Plus size={19} /></button>
          </div>
        </div>
        <label>单位
          <select name="unit" value={unit} onChange={(event) => adjustAmount(quantity, event.target.value)}>
            {[...new Set([...UNIT_OPTIONS, ...items.filter((item) => item.name === name).map((item) => item.unit), unit])].map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
      </div>
      <div className="auto-details">
        <button type="button" className="auto-preview" aria-expanded={details} onClick={() => setDetails(!details)}>
          <Sparkles size={18} />
          <span aria-live="polite">
            {name ? <>
              <strong>{zoneLabel} · {expiry ? `${formatDate(expiry)} 提醒` : "未设日期"}</strong>
              <small>{estimate}{tags.length > 0 && ` · ${tags.join("、")}`}</small>
            </> : <strong>自动填写储存位置和日期</strong>}
          </span>
          <ChevronDown className={details ? "turned" : ""} size={18} />
        </button>
        <div hidden={!details}>
          <div className="auto-fields" onInvalid={() => setDetails(true)}>
            <div className="zone-picker">
              {ZONES.map(({ key, label, icon: Icon, color }) => <button type="button" key={key} aria-pressed={zone === key}
                className={`${color} ${zone === key ? "selected" : ""}`} onClick={() => setManual({ ...manual, zone: key })}>
                <Icon size={17} />{label}{zone === key && <Check size={13} />}
              </button>)}
            </div>
            <div className="date-grid">
              <label>购买日期<span className="native-date-shell"><input type="date" value={purchased} max={todayDateValue()} onChange={(e) => setPurchased(e.target.value)} /></span></label>
              <label>到期 / 提醒日期<span className="native-date-shell"><input type="date" value={expiry} onChange={(e) => setManual({ ...manual, expiry: e.target.value })} /></span></label>
            </div>
            {manual.expiry !== undefined && <button type="button" className="text-button" onClick={() => setManual({ ...manual, expiry: undefined })}>恢复自动日期</button>}
            {guidance && guidance.startFrom !== "opened" && <div className="storage-tip">
              {guidance.advice[0]}{guidance.warning && <p>{guidance.warning}</p>}
            </div>}
            <details>
              <summary>按天数设置日期</summary>
              <label>{defaults.assumesRipe ? "成熟日期" : "起算日期"}<span className="native-date-shell"><input type="date" value={startDate} onChange={(e) => setStart(e.target.value)} /></span></label>
              <QuickExpiryOptions startDate={startDate} value={expiry} onChange={(value) => setManual({ ...manual, expiry: value })} />
            </details>
            {product ? <small className="muted">沿用已有标签和补货设置，可在库存里统一修改。</small> : <>
              <div className="tag-picker">
                {[...new Set([...DEFAULT_TAGS, ...tags])].map((tag) => <button type="button" key={tag} className={tags.includes(tag) ? "selected" : ""}
                  onClick={() => setManual({ ...manual, tags: tags.includes(tag) ? tags.filter((value) => value !== tag) : [...tags, tag] })}>{tag}</button>)}
              </div>
              <div className="custom-tag">
                <input placeholder="自定义标签" maxLength={20} value={customTag} onChange={(e) => setCustomTag(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); addTag(); } }} />
                <button type="button" onClick={addTag}>添加</button>
              </div>
              <div className="stock-reminder-setting">
                <label className="checkbox-setting"><input type="checkbox" checked={remind} onChange={(e) => setRemind(e.target.checked)} />低库存时提醒补货</label>
                {remind && <label>提醒阈值<input name="threshold" type="number" inputMode="decimal" min="0" step="0.01" defaultValue="1" required /></label>}
              </div>
            </>}
            <label>备注<textarea name="notes" rows={2} maxLength={500} /></label>
          </div>
        </div>
      </div>
      {expiry && manual.expiry === undefined && <small className="estimate-note">{guidance?.qualityOnly ? "品质参考日期" : "估算日期仅供提醒"}，请以包装标注为准。</small>}
      {error && <p role="alert" className="form-error"><CircleAlert size={16} />{error}</p>}
      <footer>
        <button type="submit" value="done" className="primary-button" disabled={saving}>{saving ? "保存中…" : name ? `入库 · ${name} ${quantity}${unit}` : "确认入库"}</button>
        {!embedded && <button type="submit" value="more" className="secondary-button" disabled={saving}>保存并继续</button>}
      </footer>
    </form>
  </div>;
}
