"use client";

export function powertrainLabel(kind?: string | null) {
    return ({ electric: "Electric (EV)", gasoline: "Gasoline", diesel: "Diesel", hybrid: "Hybrid" } as Record<string, string>)[kind || ""] || "Powertrain unknown";
}

export function powertrainSelection(vehicle: {powertrain?: string | null; fuel_type?: string | null; secondary_fuel_type?: string | null}) {
    if (vehicle.powertrain === "hybrid") {
        const fuel = `${vehicle.fuel_type || ""} ${vehicle.secondary_fuel_type || ""}`.toLowerCase();
        if (fuel.includes("diesel") && !fuel.includes("gasoline")) return "hybrid_diesel";
        if (fuel.includes("gasoline") && !fuel.includes("diesel")) return "hybrid_gasoline";
        return "hybrid";
    }
    return ["electric", "gasoline", "diesel"].includes(vehicle.powertrain || "") ? vehicle.powertrain! : "unknown";
}

export default function PowertrainSelect({value, onChange}: {value: string; onChange: (value: string) => void}) {
    return <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
        Powertrain
        <select value={value} onChange={e => onChange(e.target.value)} className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-normal normal-case text-slate-900 outline-none focus:border-[#001F3F]">
            <option value="unknown">Not sure</option>
            <option value="gasoline">Gasoline</option>
            <option value="diesel">Diesel</option>
            <option value="electric">Battery electric (EV)</option>
            <option value="hybrid_gasoline">Gasoline hybrid / plug-in hybrid</option>
            <option value="hybrid_diesel">Diesel hybrid / plug-in hybrid</option>
            <option value="hybrid">Hybrid (engine fuel unknown)</option>
        </select>
        <span className="mt-1 block normal-case font-normal text-slate-500">Used only to select applicable maintenance. VIN-decoded powertrains are automatic.</span>
    </label>;
}
