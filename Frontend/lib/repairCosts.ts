export type CostBand = { low: number; high: number };
export type CostEstimate = CostBand & {
    currency: "USD"; scope: "vehicle_reference" | "us_reference";
    source: string; job: string; parts: CostBand | null; labor: CostBand | null;
    reviewed_on: string;
};
type Repair = { part: string; cost_estimate?: CostEstimate | null };
export type CostSummary = { low: number; high: number; known: number; missing: number };
export function validBand(b?: CostBand | null): b is CostBand {
    return !!b && Number.isFinite(b.low) && Number.isFinite(b.high) && b.low > 0 && b.high >= b.low;
}
export function formatBand(b: CostBand): string {
    return `$${b.low.toLocaleString("en-US")}–$${b.high.toLocaleString("en-US")}`;
}
export function repairCost(p: Repair): string {
    return validBand(p.cost_estimate) && p.cost_estimate.currency === "USD" ? formatBand(p.cost_estimate) : "Quote needed";
}
export function summarizeCosts(items: Repair[]): CostSummary {
    const result: CostSummary = {low: 0, high: 0, known: 0, missing: 0};
    for (const item of items) {
        if (item.part === "None expected soon") continue;
        const b = item.cost_estimate;
        if (validBand(b) && b.currency === "USD") {
            result.low += b.low; result.high += b.high; result.known++;
        } else result.missing++;
    }
    return result;
}
export function combineCosts(items: CostSummary[]): CostSummary {
    return items.reduce((a,b) => ({low:a.low+b.low, high:a.high+b.high, known:a.known+b.known, missing:a.missing+b.missing}), {low:0,high:0,known:0,missing:0});
}
export function summaryCost(s: CostSummary): string {
    if (!s.known) return s.missing ? "Quote needed" : "$0";
    return formatBand(s) + (s.missing ? " + quotes" : "");
}
