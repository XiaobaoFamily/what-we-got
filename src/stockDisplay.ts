import { Archive, Refrigerator, Snowflake } from "lucide-react";
import type { StorageZone } from "./types";

export const DEFAULT_TAGS = [
  "小宝",
  "蔬菜",
  "瓜果",
  "肉类",
  "海鲜",
  "蛋类",
  "豆制品",
  "预制菜",
  "调味料",
  "饮料",
  "主食",
  "零食",
  "烘焙",
  "乳制品",
  "日用品"
];

export const QUICK_EXPIRY_DAYS = [7, 30, 90, 180, 360] as const;

export const ZONES: Array<{ key: StorageZone; label: string; icon: typeof Archive; color: string }> = [
  { key: "pantry", label: "常温", icon: Archive, color: "amber" },
  { key: "chilled", label: "冷藏", icon: Refrigerator, color: "blue" },
  { key: "frozen", label: "冷冻", icon: Snowflake, color: "indigo" }
];

export function formatQuantity(value: number) {
  const number = Number(value);
  return Number.isInteger(number) ? String(number) : number.toFixed(2).replace(/0+$/, "");
}

export function formatDate(date: string) {
  return new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric", year: "numeric" }).format(new Date(`${date}T12:00:00`));
}

export function todayDateValue() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function dateAfterDays(startDate: string, days: number) {
  if (!startDate) return null;
  const date = new Date(`${startDate}T12:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
