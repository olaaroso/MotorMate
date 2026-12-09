"use client";
import {useEffect, useState} from "react";
import {authenticatedFetch} from "@/lib/authenticatedFetch";
const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
interface Reading {date: string; mileage: number; source: string}
interface History {readings: Reading[]; statistics: {days: number; average_monthly_miles: number; projected_annual_miles: number} | null; current_mileage: number | null}
const sourceNames: Record<string,string> = {registration:"Registration", owner_edit:"Odometer update", correction:"Odometer correction", service_record:"Service record", service_confirmation:"Service mileage confirmed", mechanic_completion:"Mechanic completion"};
export default function MileageHistory({vehicleId, ownerId, revision, mileage}: {vehicleId: string; ownerId?: string; revision: number; mileage: number}) {
    const [data, setData] = useState<History | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        if (!vehicleId || !ownerId) return;
        let active = true;
        setData(null); setError("");
        authenticatedFetch(`${apiUrl}/api/vin/vehicles/${encodeURIComponent(vehicleId)}/mileage-history?owner_id=${encodeURIComponent(ownerId)}`)
            .then(async res => {if (!res.ok) throw new Error("Could not load mileage history."); return res.json();})
            .then(result => {if (active) setData(result);})
            .catch(() => {if (active) setError("Could not load mileage history. Refresh to retry.");});
        return () => {active = false;};
    }, [vehicleId, ownerId, revision, mileage]);
    const points = data?.readings || [];
    const graph = points.length > 1 ? points.slice(-100) : [];
    const min = graph.length ? Math.min(...graph.map(x=>x.mileage)) : 0;
    const max = graph.length ? Math.max(...graph.map(x=>x.mileage)) : 0;
    const dates = graph.map(x=>Date.parse(x.date + "T00:00:00Z"));
    const start = dates[0] || 0, end = dates[dates.length-1] || start;
    const coords = graph.map((p,i)=>({x:48 + 384*(dates[i]-start)/Math.max(1,end-start), y:116-88*(p.mileage-min)/Math.max(1,max-min)}));
    return <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="font-bold text-[#001F3F]">Mileage history</h3>
        <p className="mt-1 text-sm text-slate-500">Recorded odometer readings from your garage and service history. Older unrecorded readings cannot be recovered. The garage retains its latest 500 odometer changes, alongside saved service records.</p>
        {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : !data ? <p className="mt-3 text-sm text-slate-500">Loading mileage history…</p> : <>
            {data.statistics ? <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Average monthly mileage</p><p className="text-xl font-bold text-[#001F3F]">{data.statistics.average_monthly_miles.toLocaleString()} mi</p></div>
                <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Projected annual mileage</p><p className="text-xl font-bold text-[#001F3F]">{data.statistics.projected_annual_miles.toLocaleString()} mi</p></div>
                <p className="text-xs text-slate-500 sm:col-span-2">Estimated from {data.statistics.days} days of recorded usage, not a guarantee of future driving.</p>
            </div> : <p className="mt-3 text-sm text-slate-500">Driving averages need at least two consistent readings on different days, spanning 7 days or more. Corrections restart the calculation.</p>}
            {graph.length > 1 && <svg className="mt-4 h-36 w-full" viewBox="0 0 460 150" role="img" aria-label="Odometer readings over time">
                <line x1="48" x2="432" y1="116" y2="116" stroke="#cbd5e1"/>
                <text x="4" y="29" fontSize="10" fill="#64748b">{max.toLocaleString()}</text><text x="4" y="116" fontSize="10" fill="#64748b">{min.toLocaleString()}</text>
                <polyline points={coords.map(p=>`${p.x},${p.y}`).join(" ")} stroke="#001F3F" strokeWidth="2" fill="none"/>
                {coords.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r="3" fill="#001F3F"><title>{graph[i].date}: {graph[i].mileage.toLocaleString()} mi</title></circle>)}
                <text x="48" y="139" fontSize="10" fill="#64748b">{graph[0].date}</text><text x="432" y="139" textAnchor="end" fontSize="10" fill="#64748b">{graph[graph.length-1].date}</text>
            </svg>}
            {points.length === 0 ? <p className="mt-3 text-sm text-slate-500">No dated mileage records yet. Your next odometer change will be recorded.</p> : <div className="mt-4 max-h-56 overflow-y-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-xs text-slate-500"><th className="py-2">Date</th><th>Odometer</th><th>Source</th></tr></thead><tbody>{[...points].reverse().map(p=><tr key={`${p.date}-${p.mileage}`} className="border-b border-slate-100"><td className="py-2">{p.date}</td><td>{p.mileage.toLocaleString()} mi</td><td>{sourceNames[p.source] || p.source}</td></tr>)}</tbody></table></div>}
        </>}
    </section>;
}
