import { LucideIcon } from "lucide-react";

type StatCardProps = {
  title: string;
  value: string | number;
  icon: LucideIcon;
  helper?: string;
  tone?: "blue" | "amber" | "green" | "slate";
};

const toneStyles = {
  blue: {
    icon: "bg-sky-50 text-[#001F3F]",
    helper: "text-sky-700",
  },
  amber: {
    icon: "bg-amber-50 text-amber-700",
    helper: "text-amber-700",
  },
  green: {
    icon: "bg-emerald-50 text-emerald-700",
    helper: "text-emerald-700",
  },
  slate: {
    icon: "bg-slate-100 text-slate-700",
    helper: "text-slate-500",
  },
};

export default function StatCard({
  title,
  value,
  icon: Icon,
  helper,
  tone = "blue",
}: StatCardProps) {
  const styles = toneStyles[tone];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-slate-500">{title}</p>
          <p className="mt-1 text-xl font-semibold tabular-nums sm:mt-3 sm:text-3xl tracking-tight text-slate-950">
            {value}
          </p>
        </div>

        <div
          className={`hidden h-11 w-11 shrink-0 sm:flex items-center justify-center rounded-xl ${styles.icon}`}
        >
          <Icon size={20} />
        </div>
      </div>

      {helper && (
        <p className={`mt-2 text-xs font-semibold ${styles.helper}`}>
          {helper}
        </p>
      )}
    </div>
  );
}
