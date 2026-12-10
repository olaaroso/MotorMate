"use client";

import { summarizeCosts, combineCosts, summaryCost, type CostSummary, type CostEstimate } from "@/lib/repairCosts";

import { authenticatedFetch } from "@/lib/authenticatedFetch";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Car,
  Hammer,
  MapPin,
  Package,
  Wrench,
} from "lucide-react";
import { onAuthStateChanged } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";

import { auth, db } from "@/lib/firebase";
import { createCarImage } from "@/lib/carImage";


type DashboardVehicle = {
  id?: string;
  vin?: string | null;
  make: string;
  model: string;
  year: string;
  mileage: number;
  maintenance: string;
  score: number;
  forecast: "missing" | "failed" | "saved";
  costs: CostSummary;
  hasAlert: boolean;
};

type PredictionItem = {
  part: string;
  probability: number;
  estimated_cost: number | null;
  cost_estimate?: CostEstimate | null;
  maintenance_score: number;
};

type ApiVehicle = {
  _id?: string;
  id?: string;
  vin?: string | null;
  make?: string;
  model?: string;
  year?: string | number;
  current_mileage?: number | string;
  driving_habits?: string;
};

const apiUrl =
    process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

function titleCase(value: string) {
  return value
      .toLowerCase()
      .split(" ")
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
}

export default function DashboardPage() {
  const [vehicles, setVehicles] = useState<DashboardVehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [displayName, setDisplayName] = useState("Mate");

  const [garageFailed, setGarageFailed] = useState(false);
  useEffect(() => {
    let request: AbortController | undefined;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      setGarageFailed(false);
      setDisplayName("Mate");
      setVehicles([]);
      if (!user) {
        setLoading(false);
        return;
      }

      setLoading(true);
      async function loadName(uid: string, fallback: string) {
        try {
          const snapshot = await getDoc(doc(db, "users", uid));
          if (!signal.aborted) setDisplayName(snapshot.data()?.firstName || fallback);
        } catch {
          if (!signal.aborted) setDisplayName(fallback);
        }
      }
      void loadName(user.uid, user.email?.split("@")[0] || "Mate");

      try {
        const response = await authenticatedFetch(
            `${apiUrl}/api/vin/vehicles/${user.uid}`, { signal }
        );

        if (!response.ok) {
          throw new Error("Failed to load vehicles.");
        }

        const result = await response.json();

        const loadedVehicles: DashboardVehicle[] = await Promise.all(
            (result.vehicles ?? []).map(async (car: ApiVehicle) => {
              const vehicleId = car._id || car.id;
              const make = titleCase(String(car.make || ""));
              const model = titleCase(String(car.model || ""));
              const year = String(car.year || "N/A");
              const mileage = Number(car.current_mileage || 0);

              let maintenance = "No forecast yet";
              let score = 0;
              let forecast: DashboardVehicle["forecast"] = "missing";
              let costs = summarizeCosts([]);
              let hasAlert = false;

              if (vehicleId) {
                try {
                  const predictionResponse = await authenticatedFetch(
                      `${apiUrl}/api/predict/vehicle/${encodeURIComponent(
                          vehicleId
                      )}?owner_id=${encodeURIComponent(user.uid)}`, { signal }
                  );

                  if (!predictionResponse.ok) throw new Error("Prediction request failed");
                  const predictionData = await predictionResponse.json();
                  const savedPrediction = predictionData.prediction;
                  if (savedPrediction) forecast = savedPrediction.forecast_available === false ? "failed" : "saved";
                  const upcoming: PredictionItem[] =
                      (savedPrediction?.upcoming_repairs || []).filter((p: PredictionItem) => p.part !== "None expected soon");
                  const recentlyServiced: unknown[] =
                      savedPrediction?.recently_serviced || [];
                  const topPrediction = upcoming[0];
                  if (topPrediction) {
                    if (topPrediction.part === "None expected soon") {
                      maintenance = "No current alerts";
                      costs = summarizeCosts([]);
                    } else {
                      maintenance = topPrediction.part;
                      score = Math.round(topPrediction.maintenance_score ?? topPrediction.probability * 100);
                      costs = summarizeCosts(upcoming);
                      hasAlert = true;
                    }
                  } else if (savedPrediction?.forecast_available === false) {
                    maintenance = "Forecast unavailable";
                  } else if (savedPrediction) {
                    maintenance =
                        recentlyServiced.length > 0
                            ? "Recently serviced"
                            : "No current alerts";
                    costs = summarizeCosts([]);
                  }
                } catch (error) {
                  if (signal.aborted) throw error;
                  forecast = "failed";
                  maintenance = "Couldn’t load prediction";
                }
              }

              return {
                id: vehicleId,
                vin: car.vin || null,
                make,
                model,
                year,
                mileage,
                maintenance,
                forecast,
                score,
                costs,
                hasAlert,
              };
            })
        );

        if (!signal.aborted) setVehicles(loadedVehicles);
      } catch (error) {
        if (signal.aborted) return;
        setGarageFailed(true);
        console.error("Failed to load dashboard:", error);
        setVehicles([]);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    });

    return () => {
      request?.abort();
      unsubscribe();
    };
  }, []);

  const maintenanceAlerts = useMemo(
      () => vehicles.filter((vehicle) => vehicle.hasAlert),
      [vehicles]
  );

  const estimatedRepairs = useMemo(
      () => combineCosts(maintenanceAlerts.map(vehicle => vehicle.costs)),
      [maintenanceAlerts]
  );

  const previewVehicles = useMemo(() => {
    const sorted = [...vehicles].sort(
        (a, b) => Number(b.hasAlert) - Number(a.hasAlert)
    );
    return sorted.slice(0, 2);
  }, [vehicles]);

  const saved = vehicles.filter(vehicle => vehicle.forecast === "saved").length;
  const actions = [
    { href: "/mechanics", title: "Find a mechanic", icon: MapPin },
    { href: "/tooldrop", title: "Browse ToolDrop", icon: Hammer },
    { href: "/rentals", title: "My rentals", icon: Package },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-5 sm:px-7 sm:py-8">
      <h1 className="mb-5 text-2xl font-semibold tracking-tight text-[#001F3F] sm:text-3xl">
        Welcome back, <span className="capitalize">{displayName}</span>
      </h1>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_16rem]">
        <section aria-label="Your garage" aria-busy={loading} className="min-w-0">
          {loading ? (
            <p role="status">Loading your vehicles…</p>
          ) : garageFailed ? (
            <p role="alert" className="text-red-800">Couldn’t load your garage. Refresh to retry.</p>
          ) : vehicles.length === 0 ? (
            <Link href="/garage" className="inline-flex min-h-12 items-center rounded-lg bg-[#001F3F] px-4 text-white">
              Add your first vehicle
            </Link>
          ) : (
            <>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,21rem),1fr))] gap-4">
                {previewVehicles.map(vehicle => (
                  <VehiclePreviewCard key={vehicle.id || vehicle.vin || [vehicle.year, vehicle.make, vehicle.model].join("-")} vehicle={vehicle} />
                ))}
              </div>
              <dl className="mt-5 grid grid-cols-3 divide-x divide-slate-300 border-y border-slate-300 py-4 text-center tabular-nums">
                {[
                  ["Vehicles", vehicles.length],
                  ["Alerts", saved ? maintenanceAlerts.length : "—"],
                  ["Repair budget", saved ? summaryCost(estimatedRepairs) : "—"],
                ].map(([label, value]) => (
                  <div key={label} className="px-1">
                    <dt className="text-xs font-medium text-slate-600 sm:text-sm">{label}</dt>
                    <dd className="mt-1 text-lg font-semibold sm:text-xl">{value}</dd>
                  </div>
                ))}
              </dl>
              {estimatedRepairs.missing > 0 && <p className="mt-2 text-xs text-slate-500">Some flagged components have no cost estimate; quotes are needed.</p>}
              {saved < vehicles.length && (
                <p className="mt-2 text-sm text-slate-600">
                  Estimates include {saved} of {vehicles.length} vehicles.
                  {vehicles.some(v => v.forecast === "failed") && " Some predictions failed to load."}
                  {vehicles.some(v => v.forecast === "missing") && " Some vehicles have no saved report."}
                </p>
              )}
            </>
          )}
          <div className="mt-2 flex flex-wrap justify-between gap-x-3 text-sm font-semibold">
            <Link className="inline-flex min-h-11 items-center" href="/garage">Open Garage →</Link>
            <Link className="inline-flex min-h-11 items-center" href="/maintenance">All maintenance →</Link>
          </div>
        </section>
        <nav aria-label="Quick actions" className="divide-y divide-slate-200">
          {actions.map(({ href, title, icon: Icon }) => (
            <Link key={href} href={href} className="flex min-h-14 items-center gap-3 font-medium hover:underline">
              <Icon size={19} />{title}<ArrowRight className="ml-auto" size={16} />
            </Link>
          ))}
        </nav>
      </div>
      {maintenanceAlerts.length > previewVehicles.length && (
        <section className="mt-6">
          <h2 className="font-semibold">More maintenance alerts</h2>
          {maintenanceAlerts.filter(v => !previewVehicles.includes(v)).map(vehicle => (
            <Link key={vehicle.id} href={reportLink(vehicle)} className="flex flex-wrap justify-between gap-2 border-b border-slate-200 py-4">
              <span>{vehicle.year} {vehicle.make} {vehicle.model} · {vehicle.maintenance}</span>
              <span>Maintenance score {vehicle.score}/100 · {summaryCost(vehicle.costs)} est. →</span>
            </Link>
          ))}
        </section>
      )}
    </div>
  );
}

function reportLink(vehicle: DashboardVehicle) {
  return vehicle.id ? `/maintenance?vehicle=${encodeURIComponent(vehicle.id)}` : "/maintenance";
}

function VehiclePreviewCard({ vehicle }: { vehicle: DashboardVehicle }) {
  const [imageFailed, setImageFailed] = useState(false);
  const tone = vehicle.score >= 80 ? "text-red-800" : vehicle.score >= 65 ? "text-amber-800" : "text-emerald-800";

  return (
    <article className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold leading-tight sm:text-xl">{vehicle.year} {vehicle.make} {vehicle.model}</h2>
          <p className="mt-1 text-sm tabular-nums text-slate-600">{vehicle.mileage.toLocaleString()} miles</p>
        </div>
        {imageFailed ? <Car size={36} aria-hidden="true" /> : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={createCarImage(vehicle.make, vehicle.model, vehicle.year)} alt=""
            width={152} height={90} className="h-16 w-1/3 object-contain sm:h-24 sm:max-w-48"
            onError={() => setImageFailed(true)} />
        )}
      </div>
      <div className="my-4 flex-1 border-t border-slate-200 pt-4">
        <p className="flex items-center gap-2 font-medium">
          <Wrench size={17} className="shrink-0" />
          {vehicle.hasAlert && "Predicted service · "}{vehicle.maintenance}
        </p>
        {vehicle.hasAlert && (
          <p className="mt-2 text-sm tabular-nums text-slate-600">
            <span className={tone}>Maintenance score {vehicle.score}/100</span> · {summaryCost(vehicle.costs)} est.
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 text-sm font-semibold">
        <Link className="inline-flex min-h-11 items-center rounded-lg bg-[#001F3F] px-3 text-white" href={reportLink(vehicle)}>
          {vehicle.forecast === "saved" ? "View report" : "Open maintenance"}
        </Link>
        <Link className="inline-flex min-h-11 items-center" href="/garage">View vehicle</Link>
      </div>
    </article>
  );
}
