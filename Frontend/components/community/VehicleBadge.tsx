import { Car } from "lucide-react";
import type { CommunityVehicleSnapshot } from "@/lib/community";

export default function VehicleBadge({ vehicle }: { vehicle: CommunityVehicleSnapshot }) {
  const name = [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" ") || "Garage vehicle";
  const mileage = typeof vehicle.mileage === "number" && vehicle.mileage > 0
    ? ` · ${vehicle.mileage.toLocaleString()} mi at time of posting`
    : "";

  return (
    <div className="inline-flex max-w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
      <Car size={16} className="shrink-0 text-[#001F3F]" />
      <span className="break-words">
        <span className="font-semibold text-[#001F3F]">{name}</span>
        {mileage}
      </span>
    </div>
  );
}
