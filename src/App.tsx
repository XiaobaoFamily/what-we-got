import { Inventory } from "./Inventory";
import { AddInventory } from "./AddInventory";
import { QuickExpiryOptions } from "./QuickExpiryOptions";
import { DEFAULT_TAGS, ZONES, formatDate, formatQuantity, todayDateValue } from "./stockDisplay";
import { UNIT_OPTIONS } from "./lib/purchase";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { CaloriesPage } from "./CaloriesPage";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import {
  Archive,
  BookOpenText,
  Cat,
  Flame,
  Check,
  ChevronRight,
  CircleAlert,
  DoorOpen,
  Eye,
  EyeOff,
  LoaderCircle,
  Pencil,
  Plus,
  Refrigerator,
  RotateCcw,
  Search,
  Settings,
  ShoppingBasket,
  Trash2,
  WifiOff,
  X
} from "lucide-react";
import {
  formatShelfLife,
  searchOpeningRules,
  openingSuggestedDays,
  SHELF_LIFE_RULES,
  type FoodCategory,
  type FoodCondition,
  type FoodRiskLevel,
  type ShelfLifeGuidance,
  type ShelfLifeRule,
  type ShelfLifeStartPoint
} from "./data/shelfLifeRules";
import { supabase } from "./lib/supabase";
import type { Household, HouseholdShelfLifeRule, InventoryItem, ShoppingList, ShoppingListItem, StorageZone } from "./types";
import { effectiveExpiry, sortBatches, restockSuggestions } from "./lib/inventory";

type Tab = "add" | "inventory" | "shopping" | "calories" | "rules";

function App() {
  const [session, setSession] = useState<Session | null>();
  const [logoutError, setLogoutError] = useState("");

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setLogoutError("");
    });
    return () => data.subscription.unsubscribe();
  }, []);

  async function signOut() {
    setLogoutError("");
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) setLogoutError("退出失败，请检查网络后再试。");
  }

  if (session === undefined) return <FullPageLoader label="正在打开家里的清单…" />;
  if (!session) return <AuthScreen />;
  return <>
    <HouseholdRouter key={session.user.id} client={supabase} session={session} onDisconnect={signOut} />
    {logoutError && <div className="toast" role="alert">{logoutError}</div>}
  </>;
}

function Brand() {
  return <div className="brand"><img src={`${import.meta.env.BASE_URL}favicon.svg`} width="36" height="36" alt="" />家里有啥</div>;
}

function FullPageLoader({ label }: { label: string }) {
  return (
    <main className="center-page">
      <div className="loader-card">
        <Brand />
        <LoaderCircle className="spin" size={28} />
        <p>{label}</p>
      </div>
    </main>
  );
}

function AuthScreen() {
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    const form = new FormData(event.currentTarget);
    setLoading(true);
    setError("");
    try {
      const result = await supabase.auth.signInWithPassword({
        email: String(form.get("email")).trim(),
        password: String(form.get("password"))
      });
      if (result.error) {
        setError(result.error.code === "invalid_credentials" ? "邮箱或密码不正确" : "登录失败，请稍后再试。");
      }
    } catch {
      setError("暂时无法登录，请检查网络。");
    } finally {
      setLoading(false);
    }
  }

  return <main className="auth-page">
    <section className="auth-card">
      <Brand />
      <img className="auth-art" src={`${import.meta.env.BASE_URL}kitchen.svg`} alt="" />
      <h1>欢迎回家</h1>
      <form onSubmit={submit}>
        <label>邮箱<input name="email" type="email" autoComplete="username" autoCapitalize="none" required /></label>
        <div className="login-password">
          <label htmlFor="login-password">密码</label>
          <span className="password-field">
            <input id="login-password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required />
            <button type="button" className="icon-button" aria-label={showPassword ? "隐藏密码" : "显示密码"} onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </span>
        </div>
        {error && <p role="alert" className="form-error">{error}</p>}
        <button className="primary-button" disabled={loading}>{loading ? "正在登录…" : "登录"}</button>
      </form>
    </section>
  </main>;
}

function HouseholdRouter({ client, session, onDisconnect }: { client: SupabaseClient; session: Session; onDisconnect: () => void }) {
  const [household, setHousehold] = useState<Household | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadHousehold = useCallback(async () => {
    setLoading(true);
    setError("");
    const { data, error: queryError } = await client
      .from("household_members")
      .select("household_id, households!inner(id,name)")
      .eq("user_id", session.user.id)
      .limit(1)
      .maybeSingle();
    setLoading(false);
    if (queryError) {
      setError(queryError.message);
      return;
    }
    const joined = data?.households as unknown as Household | undefined;
    setHousehold(joined ?? null);
  }, [client, session.user.id]);

  useEffect(() => { void loadHousehold(); }, [loadHousehold]);

  if (loading) return <FullPageLoader label="正在找你的家庭…" />;
  if (error) return <DatabaseError error={error} onRetry={loadHousehold} onDisconnect={onDisconnect} />;
  if (!household) return <DatabaseError error="这个账号还没有关联家庭，请确认登录邮箱。" onRetry={loadHousehold} onDisconnect={onDisconnect} />;
  return <InventoryApp client={client} household={household} email={session.user.email ?? "家庭成员"} onDisconnect={onDisconnect} />;
}

function DatabaseError({ error, onRetry, onDisconnect }: { error: string; onRetry: () => void; onDisconnect: () => void }) {
  return (
    <main className="center-page">
      <section className="error-card">
        <WifiOff size={34} />
        <h1>暂时无法打开家庭库存</h1>
        <p>{error}</p>
        <button className="primary-button" onClick={onRetry}>再试一次</button>
        <button className="text-button" onClick={onDisconnect}>退出登录</button>
      </section>
    </main>
  );
}

function InventoryApp({ client, household, email, onDisconnect }: { client: SupabaseClient; household: Household; email: string; onDisconnect: () => void }) {
  const [tab, setTab] = useState<Tab>("inventory");
  const [items, setItems] = useState<InventoryItem[]>([]);
  // Depleted templates can suggest purchases but must never count as available food.
  const stockedItems = items.filter((item) => Number(item.quantity) > 0);
  const [ruleOverrides, setRuleOverrides] = useState<HouseholdShelfLifeRule[]>([]);
  const [rulesLoading, setRulesLoading] = useState(true);
  const [rulesError, setRulesError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [openingItem, setOpeningItem] = useState<InventoryItem | null>(null);

  const loadItems = useCallback(async () => {
    const [batches, templates] = await Promise.all([client
      .from("inventory_items")
      .select("*")
      .eq("household_id", household.id)
      .order("expires_on", { ascending: true, nullsFirst: false })
      .order("name", { ascending: true }),
      client.from("inventory_templates").select("*").eq("household_id", household.id)
    ]);
    setLoading(false);
    if (batches.error || templates.error) {
      setError(templates.error ? `无法读取添加模板，请确认已执行 202610100001_inventory_templates.sql。${templates.error.message}` : batches.error!.message);
    } else {
      setError("");
      const references: InventoryItem[] = (templates.data ?? []).map((template) => ({
        ...template.snapshot,
        id: `template:${template.id}`,
        quantity: 0,
        created_at: template.learned_at,
        template_shelf_life_days: template.shelf_life_days
      }));
      setItems(sortBatches([...(batches.data ?? []) as InventoryItem[], ...references]));
    }
  }, [client, household.id]);

  const loadRuleOverrides = useCallback(async () => {
    const { data, error: queryError } = await client
      .from("household_shelf_life_rules")
      .select("*")
      .eq("household_id", household.id)
      .order("name", { ascending: true });
    setRulesLoading(false);
    if (queryError) {
      setRulesError(queryError.message);
      setRuleOverrides([]);
    } else {
      setRulesError("");
      setRuleOverrides((data ?? []) as HouseholdShelfLifeRule[]);
    }
  }, [client, household.id]);

  useEffect(() => {
    void loadItems();
    const refresh = () => { if (!document.hidden) void loadItems(); };
    document.addEventListener("visibilitychange", refresh);
    const channel = client
      .channel(`inventory-${household.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "inventory_items", filter: `household_id=eq.${household.id}` }, () => void loadItems())
      .on("postgres_changes", { event: "*", schema: "public", table: "inventory_templates", filter: `household_id=eq.${household.id}` }, () => void loadItems())
      .subscribe();
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      void client.removeChannel(channel);
    };
  }, [client, household.id, loadItems]);

  useEffect(() => {
    void loadRuleOverrides();
    const channel = client
      .channel(`shelf-life-rules-${household.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "household_shelf_life_rules", filter: `household_id=eq.${household.id}` }, () => void loadRuleOverrides())
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [client, household.id, loadRuleOverrides]);

  const effectiveShelfLifeRules = useMemo(
    () => buildEffectiveShelfLifeRules(ruleOverrides),
    [ruleOverrides]
  );

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function changeQuantity(item: InventoryItem, delta: number) {
    const next = Math.max(0, Number(item.quantity) + delta);
    setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, quantity: next } : entry));
    const { data: savedQuantity, error: updateError } = await client.rpc("adjust_inventory_quantity", { item_id: item.id, amount: delta });
    if (updateError) {
      setToast("没能更新数量，请重试");
      void loadItems();
    } else if (savedQuantity !== null) {
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, quantity: Number(savedQuantity) } : entry));
      if (Number(savedQuantity) === 0) void loadItems();
    }
  }

  async function setQuantity(item: InventoryItem, value: number) {
    const next = Math.max(0, value);
    setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, quantity: next } : entry));
    const { error: updateError } = await client.from("inventory_items").update({ quantity: next }).eq("id", item.id);
    if (updateError) {
      setToast("没能更新数量，请重试");
      void loadItems();
    } else if (next === 0) void loadItems();
  }

  async function deleteItem(item: InventoryItem) {
    if (!window.confirm(`确认删除「${item.name}」这一批？如果是已用完，请将数量设为 0，以保留添加模板。`)) return;
    const { error: deleteError } = await client.from("inventory_items").delete().eq("id", item.id);
    if (deleteError) setToast("删除失败，请重试");
    else {
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      setToast("已删除库存记录");
    }
  }

  const tabs: Array<{ id: Tab; label: string; icon: typeof Archive }> = [
    { id: "inventory", label: "库存", icon: Refrigerator },
    { id: "add", label: "入库", icon: Plus },
    { id: "shopping", label: "买菜单", icon: ShoppingBasket }
  ];

  function navigate(nextTab: Tab) {
    setShowSettings(false);
    setTab(nextTab);
    window.scrollTo(0, 0);
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <Brand />
        <nav className="desktop-tabs" aria-label="主要页面">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button key={id} className={tab === id ? "active" : ""} aria-current={tab === id ? "page" : undefined} onClick={() => navigate(id)}><Icon size={18} /> {label}</button>
          ))}
        </nav>
        <button className="household-button" aria-label="家庭设置和更多功能" onClick={() => setShowSettings(true)}><span className="household-button-name">{household.name}</span><Settings size={18} /></button>
      </header>

      <main className="app-main">
        {error && <div className="inline-error"><CircleAlert size={18} /> {error}<button onClick={loadItems}>重试</button></div>}
        {loading ? <ContentLoader /> : tab === "add" ? (
          <AddInventory client={client} household={household} items={items} shelfLifeRules={effectiveShelfLifeRules} onSaved={(more) => { void loadItems(); if (!more) { setToast("已放进库存"); navigate("inventory"); } }} />
        ) : tab === "inventory" ? (
          <Inventory items={stockedItems} onAdd={() => navigate("add")} onChangeQuantity={changeQuantity} onSetQuantity={setQuantity} onEdit={setEditingItem} onOpen={setOpeningItem} onDelete={deleteItem} />
        ) : tab === "shopping" ? (
          <ShoppingPage
            client={client}
            household={household}
            inventoryItems={items}
            shelfLifeRules={effectiveShelfLifeRules}
            onInventorySaved={() => {
              void loadItems();
              setToast("已记录到库存");
            }}
            onToast={setToast}
          />
        ) : tab === "calories" ? (
          <CaloriesPage client={client} household={household} items={items} onToast={setToast} />
        ) : (
          <RulesManager
            client={client}
            household={household}
            overrides={ruleOverrides}
            loading={rulesLoading}
            loadError={rulesError}
            onChanged={loadRuleOverrides}
            onToast={setToast}
          />
        )}
      </main>

      <nav className="mobile-tabs" aria-label="主要页面">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button key={id} className={tab === id ? "active" : ""} aria-current={tab === id ? "page" : undefined} onClick={() => navigate(id)}><Icon size={21} /><span>{label}</span></button>
        ))}
      </nav>

      {showSettings && (
        <SettingsPanel household={household} email={email} onClose={() => setShowSettings(false)} onDisconnect={onDisconnect} navigate={navigate} />
      )}
      {editingItem && (
        <EditInventoryPanel
          key={editingItem.id}
          client={client}
          item={editingItem}
          onClose={() => setEditingItem(null)}
          onSaved={() => {
            setEditingItem(null);
            void loadItems();
            setToast("库存记录已更新");
          }}
        />
      )}
      {openingItem && <OpenBatchPanel client={client} item={openingItem} shelfLifeRules={effectiveShelfLifeRules} onClose={() => setOpeningItem(null)} onSaved={() => { setOpeningItem(null); void loadItems(); setToast("已记录开封信息"); }} />}
      {toast && <div className="toast" role="status"><Check size={17} /> {toast}</div>}
    </div>
  );
}

function ContentLoader() {
  return <div className="content-loader"><LoaderCircle className="spin" /><span>正在整理库存…</span></div>;
}

function ShoppingPage({ client, household, inventoryItems, shelfLifeRules, onInventorySaved, onToast }: { client: SupabaseClient; household: Household; inventoryItems: InventoryItem[]; shelfLifeRules: ShelfLifeRule[]; onInventorySaved: () => void; onToast: (message: string) => void }) {
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const [listItems, setListItems] = useState<ShoppingListItem[]>([]);
  const [selectedListId, setSelectedListId] = useState("");
  const [newListName, setNewListName] = useState("");
  const [newItemName, setNewItemName] = useState("");
  const [showNewList, setShowNewList] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [inventoryCandidate, setInventoryCandidate] = useState<ShoppingListItem | null>(null);
  const [pendingClearList, setPendingClearList] = useState<ShoppingList | null>(null);
  const [addingSuggestion, setAddingSuggestion] = useState(false);
  const restock = restockSuggestions(inventoryItems);

  const loadShopping = useCallback(async () => {
    const [listsResult, itemsResult] = await Promise.all([
      client.from("shopping_lists").select("*").eq("household_id", household.id).order("sort_order", { ascending: true }).order("created_at", { ascending: true }),
      client.from("shopping_list_items").select("*").eq("household_id", household.id).order("created_at", { ascending: true })
    ]);
    setLoading(false);
    const queryError = listsResult.error ?? itemsResult.error;
    if (queryError) {
      setLoadError(queryError.message);
      return;
    }
    const nextLists = (listsResult.data ?? []) as ShoppingList[];
    setLoadError("");
    setLists(nextLists);
    setListItems((itemsResult.data ?? []) as ShoppingListItem[]);
    setSelectedListId((current) => nextLists.some((list) => list.id === current) ? current : nextLists[0]?.id ?? "");
  }, [client, household.id]);

  useEffect(() => {
    void loadShopping();
    const channel = client
      .channel(`shopping-${household.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "shopping_lists", filter: `household_id=eq.${household.id}` }, () => void loadShopping())
      .on("postgres_changes", { event: "*", schema: "public", table: "shopping_list_items", filter: `household_id=eq.${household.id}` }, () => void loadShopping())
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [client, household.id, loadShopping]);

  const activeList = lists.find((list) => list.id === selectedListId) ?? null;
  const activeItems = listItems
    .filter((item) => item.shopping_list_id === selectedListId)
    .sort((a, b) => Number(a.checked) - Number(b.checked) || a.created_at.localeCompare(b.created_at));
  const remainingCount = activeItems.filter((item) => !item.checked).length;
  const isAlreadyListed = (name: string) => activeItems.some((item) => !item.checked && item.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase());
  const otherListsContaining = (name: string) => lists.filter((list) => list.id !== selectedListId && listItems.some((item) => item.shopping_list_id === list.id && !item.checked && item.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase())).map((list) => list.name);

  async function addRestock(item: InventoryItem) {
    if (!activeList || addingSuggestion || isAlreadyListed(item.name)) return;
    const target = activeList;
    setAddingSuggestion(true);
    try {
      const { data: pending, error: checkError } = await client.from("shopping_list_items").select("*").eq("household_id", household.id).eq("shopping_list_id", target.id).eq("checked", false);
      if (checkError) throw checkError;
      const duplicate = pending?.find((entry) => entry.name.trim().toLocaleLowerCase() === item.name.trim().toLocaleLowerCase());
      if (duplicate) {
        setListItems((current) => [...current.filter((entry) => entry.id !== duplicate.id), duplicate as ShoppingListItem]);
        onToast("已在清单");
        return;
      }
      const { data, error } = await client.from("shopping_list_items").insert({ household_id: household.id, shopping_list_id: target.id, name: item.name }).select("*").single();
      if (error) throw error;
      setListItems((current) => [...current.filter((entry) => entry.id !== data.id), data as ShoppingListItem]);
      onToast(`已加入 ${target.name}`);
    } catch {
      onToast("加入买菜单失败，请重试");
    } finally { setAddingSuggestion(false); }
  }

  async function addList(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newListName.trim();
    if (!name) return;
    setSaving(true);
    const nextOrder = Math.max(0, ...lists.map((list) => Number(list.sort_order))) + 10;
    const { data, error } = await client.from("shopping_lists").insert({ household_id: household.id, name, sort_order: nextOrder }).select("*").single();
    setSaving(false);
    if (error) {
      onToast(error.code === "23505" ? "已经有同名买菜单" : "新增买菜单失败，请重试");
      return;
    }
    const created = data as ShoppingList;
    setLists((current) => [...current, created]);
    setSelectedListId(created.id);
    setNewListName("");
    setShowNewList(false);
  }

  async function deleteList() {
    if (!activeList || !window.confirm(`确认删除「${activeList.name}」买菜单和其中所有项目？`)) return;
    const { error } = await client.from("shopping_lists").delete().eq("id", activeList.id).eq("household_id", household.id);
    if (error) {
      onToast("删除买菜单失败，请重试");
      return;
    }
    setLists((current) => current.filter((list) => list.id !== activeList.id));
    setListItems((current) => current.filter((item) => item.shopping_list_id !== activeList.id));
    setSelectedListId(lists.find((list) => list.id !== activeList.id)?.id ?? "");
    onToast("买菜单已删除");
  }

  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newItemName.trim();
    if (!name || !activeList) return;
    setSaving(true);
    const { data, error } = await client.from("shopping_list_items").insert({ household_id: household.id, shopping_list_id: activeList.id, name }).select("*").single();
    setSaving(false);
    if (error) {
      onToast("添加购买项目失败，请重试");
      return;
    }
    setListItems((current) => [...current, data as ShoppingListItem]);
    setNewItemName("");
  }

  async function deleteItem(item: ShoppingListItem) {
    const { error } = await client.from("shopping_list_items").delete().eq("id", item.id).eq("household_id", household.id);
    if (error) {
      onToast("删除购买项目失败，请重试");
      return;
    }
    setListItems((current) => current.filter((entry) => entry.id !== item.id));
  }

  async function toggleItem(item: ShoppingListItem) {
    const checked = !item.checked;
    const updatedItem = { ...item, checked };
    const nextItems = listItems.map((entry) => entry.id === item.id ? updatedItem : entry);
    setListItems(nextItems);
    const { error } = await client.from("shopping_list_items").update({ checked }).eq("id", item.id).eq("household_id", household.id);
    if (error) {
      onToast("更新购买项目失败，请重试");
      void loadShopping();
      return;
    }
  }

  function finishInventoryRecord() {
    if (!inventoryCandidate) return;
    setListItems((current) => current.map((entry) => entry.id === inventoryCandidate.id ? { ...entry, stocked_at: new Date().toISOString() } : entry));
    setInventoryCandidate(null);
    void loadShopping();
    onInventorySaved();
  }

  async function clearCompletedList() {
    if (!pendingClearList) return;
    const list = pendingClearList;
    setPendingClearList(null);
    const { error } = await client.from("shopping_list_items").delete().eq("shopping_list_id", list.id).eq("household_id", household.id).eq("checked", true);
    if (error) {
      onToast("清空买菜单失败，请重试");
      return;
    }
    setListItems((current) => current.filter((item) => item.shopping_list_id !== list.id || !item.checked));
    onToast(`已清空「${list.name}」`);
  }

  return (
    <div className="page shopping-page">
      <div className="page-heading shopping-heading"><h1>买菜单</h1><button className="text-button" onClick={() => setShowNewList(!showNewList)}><Plus size={18} />新建清单</button></div>

      {loadError ? (
        <div className="rules-migration-error"><CircleAlert size={19} /><span><strong>买菜单数据库还没有准备好</strong><small>请先在 Supabase SQL Editor 运行 migration：202609220001_shopping_lists_and_optional_low_stock.sql</small><small>{loadError}</small></span></div>
      ) : loading ? <ContentLoader /> : (
        <>
          <section className="shopping-toolbar">
            <select aria-label="选择买菜单" value={selectedListId} onChange={(event) => setSelectedListId(event.target.value)} disabled={lists.length === 0}>
                {lists.length === 0 ? <option value="">还没有买菜单</option> : lists.map((list) => {
                  const listEntries = listItems.filter((item) => item.shopping_list_id === list.id);
                  const pending = listEntries.filter((item) => !item.checked).length;
                  return <option key={list.id} value={list.id}>{list.name} · {pending} 项未买</option>;
                })}
            </select>
          </section>

          {showNewList && <form className="new-shopping-list" onSubmit={addList}><input value={newListName} onChange={(event) => setNewListName(event.target.value)} placeholder="例如：Trader Joe's" maxLength={40} autoFocus /><button className="primary-button" disabled={saving || !newListName.trim()}><Plus size={17} />创建</button><button type="button" className="icon-button" onClick={() => setShowNewList(false)} aria-label="取消新增"><X size={19} /></button></form>}

          <details className="restock-suggestions">
            <summary>补货建议 · {restock.length}</summary>
            {!restock.length ? <p className="muted">暂无需要补货的物品</p> : <div>{restock.map((item) => {
              const otherLists = otherListsContaining(item.name);
              return <div className="restock-row" key={`${item.name}:${item.unit}`}>
              <div><strong>{item.name}</strong><small>{item.quantity === 0 ? `已用完 · ${item.unit}` : `剩余 ${formatQuantity(item.quantity)} ${item.unit}`} · 提醒阈值 {formatQuantity(item.low_stock_threshold)} {item.unit}</small>{otherLists.length > 0 && <small>已在其他清单：{otherLists.join("、")}</small>}</div>
              <button className="batch-open-button" disabled={!activeList || addingSuggestion || isAlreadyListed(item.name)} onClick={() => void addRestock(item)}>{isAlreadyListed(item.name) ? "已在清单" : "加入当前买菜单"}</button>
            </div>; })}</div>}
            {!activeList && restock.length > 0 && <p className="muted">先建立一个买菜单，即可加入补货物品。</p>}
          </details>

          {activeList ? (
            <section className="shopping-card">
              <header><div><span className="shopping-store-icon"><ShoppingBasket size={21} /></span><span><h2>{activeList.name}</h2><p>{activeItems.length === 0 ? "还没有要买的东西" : `${remainingCount} 项未买 · ${activeItems.length - remainingCount} 项已买`}</p></span></div><button className="icon-button shopping-list-delete" onClick={deleteList} aria-label={`删除 ${activeList.name} 买菜单`}><Trash2 size={17} /></button></header>
              <form className="shopping-item-form" onSubmit={addItem}><input value={newItemName} onChange={(event) => setNewItemName(event.target.value)} placeholder={`添加要从 ${activeList.name} 买的东西`} maxLength={120} /><button className="primary-button" disabled={saving || !newItemName.trim()}><Plus size={18} />添加</button></form>
              {activeItems.length === 0 ? <div className="shopping-empty"><ShoppingBasket size={30} /><strong>购物清单还是空的</strong><span>在上面输入要买的菜或日用品。</span></div> : <div className="shopping-checklist">{activeItems.map((item) => <div className={`shopping-item ${item.checked ? "checked" : ""}`} key={item.id}>
                <button className="shopping-check" onClick={() => void toggleItem(item)} aria-label={item.checked ? `将 ${item.name} 标记为未买` : `将 ${item.name} 标记为已买`}>{item.checked && <Check size={17} />}</button>
                <button className="shopping-item-name" onClick={() => void toggleItem(item)}>{item.name}</button>
                <button className="icon-button shopping-item-delete" onClick={() => void deleteItem(item)} aria-label={`删除 ${item.name}`}><Trash2 size={16} /></button>
                {item.checked && <div className="shopping-stock-action">{item.stocked_at ? <span><Check size={14} />已入库</span> : <button className="batch-open-button" onClick={() => setInventoryCandidate(item)}>记录库存</button>}</div>}
              </div>)}</div>}
              {activeItems.length > 0 && remainingCount === 0 && <div className="shopping-clear-action"><button className="text-button" onClick={() => setPendingClearList(activeList)}>清空已购买项目</button></div>}
            </section>
          ) : <div className="inventory-empty"><ShoppingBasket size={34} /><h2>先建立一个买菜单</h2><p>可以按商店分别记录需要购买的东西。</p></div>}
        </>
      )}

      {inventoryCandidate && <PurchasedInventoryPanel key={inventoryCandidate.id} client={client} household={household} items={inventoryItems} shelfLifeRules={shelfLifeRules} itemName={inventoryCandidate.name} shoppingItemId={inventoryCandidate.id} onClose={() => setInventoryCandidate(null)} onSaved={finishInventoryRecord} />}
      {pendingClearList && <DecisionDialog title={`清空「${pendingClearList.name}」已购买项目？`} description={`其中还有 ${listItems.filter((entry) => entry.shopping_list_id === pendingClearList.id && entry.checked && !entry.stocked_at).length} 项未记录库存。可以先保留，稍后入库；继续清空将移除这些购买项目，不影响已有库存。`} primaryLabel="清空买菜单" secondaryLabel="先保留" onPrimary={() => void clearCompletedList()} onSecondary={() => setPendingClearList(null)} onClose={() => setPendingClearList(null)} />}
    </div>
  );
}

function DecisionDialog({ title, description, primaryLabel, secondaryLabel, onPrimary, onSecondary, onClose }: { title: string; description: string; primaryLabel: string; secondaryLabel: string; onPrimary: () => void; onSecondary: () => void; onClose: () => void }) {
  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div className="modal-backdrop decision-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="decision-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <span className="decision-icon"><Check size={25} /></span>
        <h2>{title}</h2>
        <p>{description}</p>
        <div><button className="secondary-button" onClick={onSecondary}>{secondaryLabel}</button><button className="primary-button" onClick={onPrimary}>{primaryLabel}</button></div>
      </section>
    </div>
  );
}

function PurchasedInventoryPanel({ client, household, items, shelfLifeRules, itemName, shoppingItemId, onClose, onSaved }: { client: SupabaseClient; household: Household; items: InventoryItem[]; shelfLifeRules: ShelfLifeRule[]; itemName: string; shoppingItemId: string; onClose: () => void; onSaved: () => void }) {
  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div className="modal-backdrop edit-inventory-backdrop purchased-inventory-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="purchased-inventory-panel" role="dialog" aria-modal="true" aria-label={`记录 ${itemName} 的库存`}>
        <header><div><span className="eyebrow">从买菜单加入库存</span><h2>记录「{itemName}」</h2></div><button className="icon-button" onClick={onClose} aria-label="关闭入库窗口"><X size={20} /></button></header>
        <AddInventory client={client} household={household} items={items} shelfLifeRules={shelfLifeRules} initialName={itemName} shoppingItemId={shoppingItemId} embedded onSaved={onSaved} />
      </section>
    </div>
  );
}

type RuleEntry = {
  key: string;
  baseRuleId: string | null;
  overrideId: string | null;
  rule: ShelfLifeRule;
  storageZone: StorageZone;
  guidance: ShelfLifeGuidance;
  customized: boolean;
  custom: boolean;
};

type RuleDraft = {
  overrideId: string | null;
  baseRuleId: string | null;
  name: string;
  aliases: string;
  category: FoodCategory;
  conditions: FoodCondition[];
  riskLevel: FoodRiskLevel;
  storageZone: StorageZone;
  minDays: string;
  maxDays: string;
  startFrom: ShelfLifeStartPoint;
  qualityOnly: boolean;
  labelFirst: boolean;
  advice: string;
  warning: string;
};

const FOOD_CATEGORY_OPTIONS: Array<{ value: FoodCategory; label: string }> = [
  { value: "prepared", label: "熟食 / 预制菜" },
  { value: "meat", label: "肉类" },
  { value: "seafood", label: "海鲜" },
  { value: "eggs-dairy", label: "蛋奶 / 豆制品" },
  { value: "produce", label: "果蔬" },
  { value: "pantry", label: "常温干货" },
  { value: "pet-food", label: "小宝食物" }
];

const FOOD_CONDITION_OPTIONS: Array<{ value: FoodCondition; label: string }> = [
  { value: "unopened", label: "未开封" },
  { value: "opened", label: "已开封" },
  { value: "raw", label: "生鲜" },
  { value: "cooked", label: "熟食" },
  { value: "prepared", label: "已制作" },
  { value: "whole", label: "完整" },
  { value: "cut", label: "已切开" },
  { value: "ripe", label: "已成熟" },
  { value: "homemade", label: "自制" },
  { value: "thawed", label: "已解冻" }
];

function RulesManager({ client, household, overrides, loading, loadError, onChanged, onToast }: {
  client: SupabaseClient;
  household: Household;
  overrides: HouseholdShelfLifeRule[];
  loading: boolean;
  loadError: string;
  onChanged: () => Promise<void>;
  onToast: (message: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [zone, setZone] = useState<StorageZone | "all">("all");
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const entries = useMemo(() => buildRuleManagerEntries(overrides), [overrides]);
  const filteredEntries = entries.filter((entry) => {
    const zoneMatch = zone === "all" || entry.storageZone === zone;
    const normalizedQuery = query.trim().toLocaleLowerCase("zh-CN");
    const queryMatch = !normalizedQuery || [entry.rule.name, ...entry.rule.aliases]
      .some((name) => name.toLocaleLowerCase("zh-CN").includes(normalizedQuery));
    return zoneMatch && queryMatch;
  });

  function beginAddRule() {
    setFormError("");
    setDraft({
      overrideId: null,
      baseRuleId: null,
      name: "",
      aliases: "",
      category: "pantry",
      conditions: [],
      riskLevel: "medium",
      storageZone: "pantry",
      minDays: "7",
      maxDays: "7",
      startFrom: "purchased",
      qualityOnly: false,
      labelFirst: false,
      advice: "密封保存，并标注日期。",
      warning: ""
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function beginEditRule(entry: RuleEntry) {
    setFormError("");
    setDraft({
      overrideId: entry.overrideId,
      baseRuleId: entry.baseRuleId,
      name: entry.rule.name,
      aliases: entry.rule.aliases.join("，"),
      category: entry.rule.category,
      conditions: entry.rule.conditions,
      riskLevel: entry.rule.riskLevel,
      storageZone: entry.storageZone,
      minDays: entry.guidance.minDays === null ? "" : String(entry.guidance.minDays),
      maxDays: entry.guidance.maxDays === null ? "" : String(entry.guidance.maxDays),
      startFrom: entry.guidance.startFrom,
      qualityOnly: Boolean(entry.guidance.qualityOnly),
      labelFirst: Boolean(entry.guidance.labelFirst),
      advice: entry.guidance.advice.join("\n"),
      warning: entry.guidance.warning ?? ""
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function toggleDraftCondition(condition: FoodCondition) {
    if (!draft) return;
    setDraft({
      ...draft,
      conditions: draft.conditions.includes(condition)
        ? draft.conditions.filter((value) => value !== condition)
        : [...draft.conditions, condition]
    });
  }

  async function saveRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;

    const minBlank = draft.minDays.trim() === "";
    const maxBlank = draft.maxDays.trim() === "";
    if (!draft.name.trim()) {
      setFormError("请填写食品名称。");
      return;
    }
    if (minBlank !== maxBlank) {
      setFormError("最短和最长天数需要同时填写，或者同时留空并按包装日期。");
      return;
    }
    const minDays = minBlank ? null : Number(draft.minDays);
    const maxDays = maxBlank ? null : Number(draft.maxDays);
    if (minDays !== null && (!Number.isInteger(minDays) || !Number.isInteger(maxDays) || minDays < 0 || maxDays! < minDays)) {
      setFormError("请输入有效的整数天数，且最长天数不能短于最短天数。");
      return;
    }

    const aliases = uniqueTrimmedLines(draft.aliases, /[，,\n]/);
    const advice = uniqueTrimmedLines(draft.advice, /\n/);
    const payload = {
      household_id: household.id,
      base_rule_id: draft.baseRuleId,
      name: draft.name.trim(),
      aliases,
      category: draft.category,
      conditions: draft.conditions,
      risk_level: draft.riskLevel,
      storage_zone: draft.storageZone,
      min_days: minDays,
      max_days: maxDays,
      start_from: minDays === null ? "package-date" : draft.startFrom,
      quality_only: draft.qualityOnly,
      label_first: minDays === null ? true : draft.labelFirst,
      advice,
      warning: draft.warning.trim() || null
    };

    setSaving(true);
    setFormError("");
    const matchingOverride = draft.baseRuleId
      ? overrides.find((rule) => rule.base_rule_id === draft.baseRuleId && rule.storage_zone === draft.storageZone)
      : null;
    const targetId = draft.overrideId ?? matchingOverride?.id;
    const result = targetId
      ? await client.from("household_shelf_life_rules").update(payload).eq("id", targetId).eq("household_id", household.id)
      : await client.from("household_shelf_life_rules").insert(payload);
    setSaving(false);

    if (result.error) {
      setFormError(result.error.message);
      return;
    }
    await onChanged();
    setDraft(null);
    onToast(draft.baseRuleId ? "家庭规则已更新" : "自定义规则已保存");
  }

  async function removeRule(entry: RuleEntry) {
    if (!entry.overrideId) return;
    const action = entry.custom ? "删除这条家庭规则" : "恢复这条内置规则的默认值";
    if (!window.confirm(`确认${action}？`)) return;
    const { error } = await client
      .from("household_shelf_life_rules")
      .delete()
      .eq("id", entry.overrideId)
      .eq("household_id", household.id);
    if (error) {
      onToast("规则更新失败，请重试");
      return;
    }
    if (draft?.overrideId === entry.overrideId) setDraft(null);
    await onChanged();
    onToast(entry.custom ? "自定义规则已删除" : "已恢复内置默认值");
  }

  return (
    <div className="page rules-page">
      <div className="page-heading rules-heading">
        <div><span className="eyebrow">家庭自己的保存习惯</span><h1>保质期规则</h1></div>
        <button className="primary-button add-rule-button" onClick={beginAddRule}><Plus size={18} />新增规则</button>
      </div>

      {loadError && (
        <div className="rules-migration-error">
          <CircleAlert size={19} />
          <span><strong>规则数据库尚未准备好</strong><small>请在 Supabase SQL Editor 运行 `202609140002_household_shelf_life_rules.sql`。{loadError}</small></span>
        </div>
      )}

      {draft && (
        <form className="rule-editor" onSubmit={saveRule}>
          <header>
            <span><small>{draft.baseRuleId ? "修改后只影响当前家庭" : "添加当前家庭专用规则"}</small><h2>{draft.baseRuleId ? "编辑规则" : "新增规则"}</h2></span>
            <button type="button" className="icon-button" onClick={() => setDraft(null)} aria-label="关闭规则编辑"><X size={19} /></button>
          </header>

          <div className="rule-editor-grid two">
            <label>食品名称<input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="例如：自制猫饭" maxLength={80} required /></label>
            <label>别名 <span className="optional">用逗号分隔</span><input value={draft.aliases} onChange={(event) => setDraft({ ...draft, aliases: event.target.value })} placeholder="例如：猫咪鲜食，熟猫饭" /></label>
          </div>

          <div className="rule-editor-grid three">
            <label>类别<select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value as FoodCategory })}>{FOOD_CATEGORY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            <label>储存区域<select value={draft.storageZone} disabled={Boolean(draft.baseRuleId)} onChange={(event) => setDraft({ ...draft, storageZone: event.target.value as StorageZone })}>{ZONES.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}</select></label>
            <label>风险提示<select value={draft.riskLevel} onChange={(event) => setDraft({ ...draft, riskLevel: event.target.value as FoodRiskLevel })}><option value="low">品质参考</option><option value="medium">注意保存</option><option value="high">需注意安全</option></select></label>
          </div>

          <fieldset className="condition-editor">
            <legend>食品状态 <span>可多选，帮助名称相近时准确匹配</span></legend>
            <div>{FOOD_CONDITION_OPTIONS.map((option) => <button type="button" key={option.value} className={draft.conditions.includes(option.value) ? "selected" : ""} onClick={() => toggleDraftCondition(option.value)}>{option.label}{draft.conditions.includes(option.value) && <Check size={13} />}</button>)}</div>
          </fieldset>

          <div className="rule-editor-grid three duration-editor">
            <label>最短天数<input type="number" min="0" step="1" value={draft.minDays} onChange={(event) => setDraft({ ...draft, minDays: event.target.value })} placeholder="留空则按包装" /></label>
            <label>最长天数<input type="number" min="0" step="1" value={draft.maxDays} onChange={(event) => setDraft({ ...draft, maxDays: event.target.value })} placeholder="留空则按包装" /></label>
            <label>从哪天开始<select value={draft.startFrom} disabled={!draft.minDays && !draft.maxDays} onChange={(event) => setDraft({ ...draft, startFrom: event.target.value as ShelfLifeStartPoint })}>{Object.entries(SHELF_LIFE_START_LABELS).map(([value, label]) => <option key={value} value={value}>{label}日期</option>)}</select></label>
          </div>

          <div className="rule-flags">
            <label><input type="checkbox" checked={draft.labelFirst} onChange={(event) => setDraft({ ...draft, labelFirst: event.target.checked })} />包装日期优先</label>
            <label><input type="checkbox" checked={draft.qualityOnly} onChange={(event) => setDraft({ ...draft, qualityOnly: event.target.checked })} />只是最佳品质建议</label>
          </div>

          <label>保存建议 <span className="optional">每行一条</span><textarea rows={4} value={draft.advice} onChange={(event) => setDraft({ ...draft, advice: event.target.value })} placeholder="密封保存，并标注日期。" /></label>
          <label>安全提醒 <span className="optional">可选</span><textarea rows={2} maxLength={500} value={draft.warning} onChange={(event) => setDraft({ ...draft, warning: event.target.value })} /></label>
          {formError && <p className="form-error"><CircleAlert size={16} />{formError}</p>}
          <div className="rule-editor-actions"><button type="button" className="secondary-button" onClick={() => setDraft(null)}>取消</button><button className="primary-button" disabled={saving}>{saving && <LoaderCircle className="spin" size={17} />}保存家庭规则</button></div>
        </form>
      )}

      <div className="rules-toolbar">
        <div className="search-field"><Search size={18} /><input aria-label="搜索保质期规则" placeholder="搜索名称或别名" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
        <div className="zone-tabs">
          <button className={zone === "all" ? "active" : ""} onClick={() => setZone("all")}>全部 <span>{entries.length}</span></button>
          {ZONES.map((option) => <button key={option.key} className={zone === option.key ? "active" : ""} onClick={() => setZone(option.key)}>{option.label} <span>{entries.filter((entry) => entry.storageZone === option.key).length}</span></button>)}
        </div>
      </div>

      {loading ? <ContentLoader /> : filteredEntries.length === 0 ? (
        <div className="inventory-empty"><BookOpenText size={34} /><h2>没有找到规则</h2><p>换个关键词，或者新增一条家庭规则。</p></div>
      ) : (
        <div className="rules-list">
          {filteredEntries.map((entry) => {
            const zoneInfo = ZONES.find((option) => option.key === entry.storageZone)!;
            const ZoneIcon = zoneInfo.icon;
            return (
              <article className="rule-card" key={entry.key}>
                <span className={`rule-zone ${zoneInfo.color}`}><ZoneIcon size={18} />{zoneInfo.label}</span>
                <div className="rule-card-main">
                  <div className="rule-title-line"><h2>{entry.rule.name}</h2>{entry.customized && <span>{entry.custom ? "家庭新增" : "家庭已修改"}</span>}</div>
                  <div className="rule-meta"><strong>{formatShelfLife(entry.guidance)}</strong><span>{shelfLifeStartLabel(entry.guidance.startFrom)}日期起算</span><span>{riskLevelLabel(entry.rule.riskLevel)}</span>{entry.guidance.labelFirst && <span>包装优先</span>}</div>
                  {entry.rule.aliases.length > 0 && <p className="rule-aliases">别名：{entry.rule.aliases.join("、")}</p>}
                  {entry.guidance.advice.length > 0 && <p className="rule-advice">{entry.guidance.advice.slice(0, 2).join(" ")}</p>}
                </div>
                <div className="rule-card-actions">
                  <button onClick={() => beginEditRule(entry)} aria-label={`编辑${entry.rule.name}`}><Pencil size={16} />编辑</button>
                  {entry.overrideId && <button className="rule-remove" onClick={() => void removeRule(entry)}>{entry.custom ? <Trash2 size={16} /> : <RotateCcw size={16} />}{entry.custom ? "删除" : "恢复默认"}</button>}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <p className="retention-note"><BookOpenText size={16} />家庭规则会覆盖内置建议；包装说明仍应优先，拿不准时不要品尝。</p>
    </div>
  );
}

function OpenBatchPanel({ client, item, shelfLifeRules, onClose, onSaved }: { client: SupabaseClient; item: InventoryItem; shelfLifeRules: ShelfLifeRule[]; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState(String(Math.min(1, Number(item.quantity))));
  const [openedOn, setOpenedOn] = useState(todayDateValue());
  const matches = useMemo(() => searchOpeningRules(item.name, item.storage_zone, shelfLifeRules), [item.name, item.storage_zone, shelfLifeRules]);
  const [selectedRuleId, setSelectedRuleId] = useState("");
  const match = matches.find((entry) => entry.rule.id === selectedRuleId) ?? matches[0];
  const [manualDays, setDays] = useState<string | null>(null);
  const days = manualDays ?? openingSuggestedDays(match?.guidance ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const preview = days && Number(days) > 0 ? effectiveExpiry({ ...item, opened_on: openedOn, opened_days: Number(days) }) : null;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const { error } = await client.rpc("open_inventory_batch", { batch_id: item.id, amount: Number(amount), opened_date: openedOn, use_within_days: Number(days) });
    setSaving(false);
    if (error) { setError(error.message); return; }
    onSaved();
  }
  return <div className="modal-backdrop edit-inventory-backdrop">
    <form className="edit-inventory-panel" role="dialog" aria-modal="true" aria-label={`开封 ${item.name}`} onSubmit={submit}>
      <header><h2>开封「{item.name}」</h2><button type="button" className="icon-button" disabled={saving} onClick={onClose} aria-label="关闭"><X size={20} /></button></header>
      <div className="edit-inventory-fields">
        <p className="muted">部分开封会自动拆成两批，总库存数量不变。</p>
        <label>本次开封数量（{item.unit}，本批剩余 {formatQuantity(item.quantity)}）<input type="number" min="0.01" max={Number(item.quantity)} step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label>开封日期<span className="native-date-shell"><input type="date" required max={todayDateValue()} value={openedOn} onChange={(e) => setOpenedOn(e.target.value)} /></span></label>
        {match ? <section className="shelf-life-suggestion">
          <strong>{match.rule.id.startsWith("household:") ? "家庭规则" : "内置规则"}：{match.rule.name}</strong>
          {matches.length > 1 && <label>选择匹配规则<select value={match.rule.id} onChange={(e) => { setSelectedRuleId(e.target.value); setDays(null); }}>{matches.map((entry) => <option key={entry.rule.id} value={entry.rule.id}>{entry.rule.name}</option>)}</select></label>}
          <span>{openingSuggestedDays(match.guidance) ? `建议 ${formatShelfLife(match.guidance!)}，默认按较短期限填写，可手动调整。` : "请按包装上的开封后说明填写天数。"}</span>
          <ul className="storage-advice">{match.guidance?.advice.map((advice) => <li key={advice}>{advice}</li>)}</ul>
          {match.guidance?.warning && <p className="shelf-life-warning">{match.guidance.warning}</p>}
        </section> : <p className="muted">暂时没有匹配的开封规则，请按包装说明填写。</p>}
        <label>开封后多少天内用完<input type="number" min="1" max="3650" step="1" required value={days} placeholder="按包装说明填写" onChange={(e) => setDays(e.target.value)} /></label>
        <div className="quick-expiry-options"><div>{[1, 3, 5, 7, 14, 30].map((value) => <button type="button" key={value} className={Number(days) === value ? "selected" : ""} onClick={() => setDays(String(value))}>{value} 天</button>)}</div><small>快捷天数仅用于输入，请以包装上的开封后说明为准。</small></div>
        {preview && <p className="selected-existing">提醒日期：{formatDate(preview)}（与包装日期取较早值）</p>}
        {error && <p className="form-error">{error}</p>}
      </div>
      <footer><button type="button" className="secondary-button" disabled={saving} onClick={onClose}>取消</button><button className="primary-button" disabled={saving}>{saving ? "正在保存…" : "确认开封"}</button></footer>
    </form>
  </div>;
}

function EditInventoryPanel({ client, item, onClose, onSaved }: { client: SupabaseClient; item: InventoryItem; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(item.name);
  const [zone, setZone] = useState<StorageZone>(item.storage_zone);
  const [quantity, setQuantity] = useState(String(item.quantity));
  const [unit, setUnit] = useState(item.unit);
  const [lowStockEnabled, setLowStockEnabled] = useState(item.low_stock_enabled !== false);
  const [lowStockThreshold, setLowStockThreshold] = useState(String(item.low_stock_threshold));
  const [expiryStartDate, setExpiryStartDate] = useState(() => todayDateValue());
  const [expiresOn, setExpiresOn] = useState(item.expires_on ?? "");
  const [purchasedOn, setPurchasedOn] = useState(item.purchased_on ?? "");
  const [openedOn, setOpenedOn] = useState(item.opened_on ?? "");
  const [openedDays, setOpenedDays] = useState(String(item.opened_days ?? ""));
  const [tags, setTags] = useState<string[]>(item.tags ?? []);
  const [customTag, setCustomTag] = useState("");
  const [notes, setNotes] = useState(item.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const tagOptions = Array.from(new Set([...DEFAULT_TAGS, ...tags]));

  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose, saving]);

  function toggleTag(tag: string) {
    setTags((current) => current.includes(tag) ? current.filter((value) => value !== tag) : [...current, tag]);
  }

  function addCustomTag() {
    const next = customTag.trim();
    if (next && !tags.includes(next)) setTags((current) => [...current, next]);
    setCustomTag("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedQuantity = Number(quantity);
    const parsedThreshold = Number(lowStockThreshold);
    if (!name.trim()) {
      setError("请填写库存名称。");
      return;
    }
    if (!Number.isFinite(parsedQuantity) || parsedQuantity < 0 || (lowStockEnabled && (!Number.isFinite(parsedThreshold) || parsedThreshold < 0))) {
      setError("数量和低库存提醒必须是大于或等于 0 的数字。");
      return;
    }

    setSaving(true);
    setError("");
    const { error: updateError } = await client
      .from("inventory_items")
      .update({
        name: name.trim(),
        storage_zone: zone,
        quantity: parsedQuantity,
        unit,
        low_stock_enabled: lowStockEnabled,
        low_stock_threshold: Number.isFinite(parsedThreshold) && parsedThreshold >= 0 ? parsedThreshold : 0,
        expires_on: expiresOn || null,
        purchased_on: purchasedOn || null,
        opened_on: openedOn || null,
        opened_days: openedOn ? Number(openedDays) : null,
        tags,
        notes: notes.trim() || null
      })
      .eq("id", item.id)
      .eq("household_id", item.household_id);
    setSaving(false);

    if (updateError) {
      setError(updateError.message);
      return;
    }
    onSaved();
  }

  return (
    <div className="modal-backdrop edit-inventory-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <form className="edit-inventory-panel" onSubmit={submit} role="dialog" aria-modal="true" aria-label={`编辑 ${item.name}`}>
        <header>
          <div><span className="eyebrow">修改现有记录</span><h2>编辑库存</h2></div>
          <button type="button" className="icon-button" onClick={onClose} disabled={saving} aria-label="关闭编辑"><X size={20} /></button>
        </header>

        <div className="edit-inventory-fields">
          <p className="muted">名称、单位、标签和补货提醒应用于同一物品的所有批次；数量、日期和备注只修改本批。更改单位不会自动换算数量。</p>
          <label>名称<input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required /></label>
          <div className="zone-picker">
            {ZONES.map(({ key, label, icon: Icon, color }) => (
              <button type="button" key={key} className={`${color} ${zone === key ? "selected" : ""}`} onClick={() => setZone(key)}><Icon size={20} /><span>{label}</span>{zone === key && <Check size={14} />}</button>
            ))}
          </div>

          <div className="form-grid two">
            <label>当前数量<input type="number" inputMode="decimal" min="0" step="any" value={quantity} onChange={(event) => setQuantity(event.target.value)} required /></label>
            <label>单位<select value={unit} onChange={(event) => setUnit(event.target.value)}>{!UNIT_OPTIONS.includes(unit) && <option>{unit}</option>}{UNIT_OPTIONS.map((option) => <option key={option}>{option}</option>)}</select></label>
          </div>
          <div className="stock-reminder-setting">
            <label className="checkbox-setting"><input type="checkbox" checked={lowStockEnabled} onChange={(event) => setLowStockEnabled(event.target.checked)} /><span><strong>需要低库存提醒</strong><small>关闭后不会出现在买菜单的“补货建议”</small></span></label>
            {lowStockEnabled && <label>提醒阈值数量<input type="number" inputMode="decimal" min="0" step="any" value={lowStockThreshold} onChange={(event) => setLowStockThreshold(event.target.value)} required /></label>}
          </div>

          <div className="date-grid">
            <label>购买日期<span className="native-date-shell"><input type="date" max={todayDateValue()} value={purchasedOn} onChange={(event) => setPurchasedOn(event.target.value)} /></span></label>
            <label>快捷起算日期<span className="native-date-shell"><input type="date" value={expiryStartDate} onChange={(event) => setExpiryStartDate(event.target.value)} /></span></label>
            <label>保质期 / 最佳食用日期<span className="native-date-shell"><input type="date" value={expiresOn} onChange={(event) => setExpiresOn(event.target.value)} /></span></label>
          </div>
          <QuickExpiryOptions startDate={expiryStartDate} value={expiresOn} onChange={setExpiresOn} />

          {item.opened_on && <section className="stock-reminder-setting">
            {openedOn ? <><label>开封日期<span className="native-date-shell"><input type="date" required max={todayDateValue()} value={openedOn} onChange={(e) => setOpenedOn(e.target.value)} /></span></label><label>开封后用完天数<input type="number" min="1" max="3650" step="1" required value={openedDays} onChange={(e) => setOpenedDays(e.target.value)} /></label><button type="button" className="secondary-button" onClick={() => setOpenedOn("")}>撤销开封标记</button></> : <p>保存后撤销本批开封标记，已拆分的数量仍保留为独立批次。</p>}
          </section>}

          <div>
            <span className="field-label">标签 <small>可以多选</small></span>
            <div className="tag-picker edit-tag-picker">
              {tagOptions.map((tag) => <button type="button" key={tag} className={tags.includes(tag) ? "selected" : ""} onClick={() => toggleTag(tag)}>{tag === "小宝" && <Cat size={15} />}{tag}{tags.includes(tag) && <Check size={14} />}</button>)}
            </div>
          </div>
          <div className="custom-tag"><input value={customTag} onChange={(event) => setCustomTag(event.target.value)} placeholder="自定义标签" maxLength={20} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addCustomTag(); } }} /><button type="button" onClick={addCustomTag}>添加</button></div>
          <label>备注 <span className="optional">可选</span><textarea rows={3} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
        </div>

        {error && <p className="form-error"><CircleAlert size={16} />{error}</p>}
        <footer><button type="button" className="secondary-button" onClick={onClose} disabled={saving}>取消</button><button className="primary-button" disabled={saving}>{saving ? <LoaderCircle className="spin" size={17} /> : <Check size={17} />}保存修改</button></footer>
      </form>
    </div>
  );
}

function SettingsPanel({ household, email, onClose, onDisconnect, navigate }: { household: Household; email: string; onClose: () => void; onDisconnect: () => void; navigate: (tab: Tab) => void }) {
  useEffect(() => {
    function close(event: KeyboardEvent) { if (event.key === "Escape") onClose(); }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside className="settings-panel" role="dialog" aria-modal="true" aria-label="家庭设置">
        <header><h2>{household.name}</h2><button autoFocus className="icon-button" onClick={onClose} aria-label="关闭"><X size={20} /></button></header>
        <button className="more-link" onClick={() => navigate("calories")}><Flame size={19} />热量表<ChevronRight size={17} /></button>
        <button className="more-link" onClick={() => navigate("rules")}><BookOpenText size={19} />保质期规则<ChevronRight size={17} /></button>
        <section className="account-box"><span className="avatar">{email.slice(0, 1).toUpperCase()}</span><span><small>当前账号</small><strong>{email}</strong></span></section>
        <button className="disconnect-button" onClick={onDisconnect}><DoorOpen size={18} />退出登录</button>
      </aside>
    </div>
  );
}

function uniqueTrimmedLines(value: string, separator: RegExp) {
  return Array.from(new Set(value.split(separator).map((entry) => entry.trim()).filter(Boolean)));
}

function householdRuleGuidance(row: HouseholdShelfLifeRule): ShelfLifeGuidance {
  return {
    minDays: row.min_days,
    maxDays: row.max_days,
    startFrom: row.start_from,
    qualityOnly: row.quality_only,
    labelFirst: row.label_first,
    advice: row.advice,
    warning: row.warning ?? undefined
  };
}

function householdRowToShelfLifeRule(row: HouseholdShelfLifeRule): ShelfLifeRule {
  const baseRule = row.base_rule_id
    ? SHELF_LIFE_RULES.find((rule) => rule.id === row.base_rule_id)
    : undefined;
  const sourceIds: ShelfLifeRule["sourceIds"] = baseRule
    ? Array.from(new Set([...baseRule.sourceIds, "household-custom" as const]))
    : ["household-custom"];
  return {
    id: `household:${row.id}`,
    name: row.name,
    aliases: row.aliases,
    category: row.category,
    conditions: row.conditions,
    riskLevel: row.risk_level,
    storage: { [row.storage_zone]: householdRuleGuidance(row) },
    sourceIds
  };
}

function buildEffectiveShelfLifeRules(overrides: HouseholdShelfLifeRule[]): ShelfLifeRule[] {
  const overriddenKeys = new Set(
    overrides
      .filter((row) => row.base_rule_id)
      .map((row) => `${row.base_rule_id}:${row.storage_zone}`)
  );
  const builtInRules = SHELF_LIFE_RULES.flatMap((rule) => {
    const storage: ShelfLifeRule["storage"] = {};
    for (const zone of ZONES) {
      const guidance = rule.storage[zone.key];
      if (guidance && !overriddenKeys.has(`${rule.id}:${zone.key}`)) storage[zone.key] = guidance;
    }
    return Object.keys(storage).length > 0 ? [{ ...rule, storage }] : [];
  });
  return [...builtInRules, ...overrides.map(householdRowToShelfLifeRule)];
}

function buildRuleManagerEntries(overrides: HouseholdShelfLifeRule[]): RuleEntry[] {
  const overrideMap = new Map(
    overrides
      .filter((row) => row.base_rule_id)
      .map((row) => [`${row.base_rule_id}:${row.storage_zone}`, row])
  );
  const entries: RuleEntry[] = [];

  for (const rule of SHELF_LIFE_RULES) {
    for (const zone of ZONES) {
      const guidance = rule.storage[zone.key];
      if (!guidance) continue;
      const override = overrideMap.get(`${rule.id}:${zone.key}`);
      const displayedRule = override ? householdRowToShelfLifeRule(override) : rule;
      entries.push({
        key: override ? `override:${override.id}` : `builtin:${rule.id}:${zone.key}`,
        baseRuleId: rule.id,
        overrideId: override?.id ?? null,
        rule: displayedRule,
        storageZone: zone.key,
        guidance: override ? householdRuleGuidance(override) : guidance,
        customized: Boolean(override),
        custom: false
      });
    }
  }

  for (const row of overrides.filter((override) => !override.base_rule_id)) {
    const rule = householdRowToShelfLifeRule(row);
    entries.push({
      key: `custom:${row.id}`,
      baseRuleId: null,
      overrideId: row.id,
      rule,
      storageZone: row.storage_zone,
      guidance: householdRuleGuidance(row),
      customized: true,
      custom: true
    });
  }

  const zoneOrder = new Map(ZONES.map((entry, index) => [entry.key, index]));
  return entries.sort((a, b) =>
    a.rule.name.localeCompare(b.rule.name, "zh-CN")
    || (zoneOrder.get(a.storageZone) ?? 0) - (zoneOrder.get(b.storageZone) ?? 0)
  );
}

const SHELF_LIFE_START_LABELS: Record<ShelfLifeStartPoint, string> = {
  purchased: "购买",
  opened: "开封",
  prepared: "制作",
  cooked: "烹调",
  ripe: "成熟",
  thawed: "解冻",
  "package-date": "包装标注"
};

function shelfLifeStartLabel(startFrom: ShelfLifeStartPoint) {
  return SHELF_LIFE_START_LABELS[startFrom];
}

function riskLevelLabel(level: "low" | "medium" | "high") {
  if (level === "high") return "需注意安全";
  if (level === "medium") return "注意保存";
  return "品质参考";
}

export default App;
