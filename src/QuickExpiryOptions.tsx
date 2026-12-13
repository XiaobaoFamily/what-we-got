import { Check } from "lucide-react";
import { dateAfterDays, QUICK_EXPIRY_DAYS } from "./stockDisplay";

export function QuickExpiryOptions({ startDate, value, onChange }: { startDate: string; value: string; onChange: (date: string) => void }) {
  return (
    <div className="quick-expiry-options">
      <span>快速保质期</span>
      <div>
        {QUICK_EXPIRY_DAYS.map((days) => {
          const date = dateAfterDays(startDate, days);
          return (
            <button
              type="button"
              key={days}
              className={date && value === date ? "selected" : ""}
              disabled={!date}
              onClick={() => { if (date) onChange(date); }}
              aria-label={`设置为从起算日起 ${days} 天`}
            >
              {days} 天
              {date && value === date && <Check size={13} />}
            </button>
          );
        })}
      </div>
      <small>从上方的起算日期开始计算</small>
    </div>
  );
}
