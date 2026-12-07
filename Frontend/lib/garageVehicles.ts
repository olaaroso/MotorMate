import { authenticatedFetch } from "@/lib/authenticatedFetch";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

type RawGarageVehicle = {
  _id?: string;
  id?: string;
  make?: string;
  Make?: string;
  model?: string;
  Model?: string;
  year?: number | string;
  ModelYear?: number | string;
  current_mileage?: number | string;
};

export type GarageVehicleOption = {
  id: string;
  label: string;
};

export function toGarageVehicleOption(raw: RawGarageVehicle): GarageVehicleOption | null {
  const id = raw._id || raw.id;
  if (!id) return null;

  const year = raw.year || raw.ModelYear || "";
  const make = raw.make || raw.Make || "";
  const model = raw.model || raw.Model || "";
  const mileage = Number(raw.current_mileage) || 0;
  const name = [year, make, model].filter(Boolean).join(" ") || "Vehicle";

  return { id, label: mileage ? `${name} · ${mileage.toLocaleString()} mi` : name };
}

export async function fetchGarageVehicleOptions(uid: string): Promise<GarageVehicleOption[]> {
  const response = await authenticatedFetch(`${apiUrl}/api/vin/vehicles/${encodeURIComponent(uid)}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof data.detail === "string" ? data.detail : "Unable to load your Garage vehicles.");
  }
  return ((data.vehicles || []) as RawGarageVehicle[])
    .map(toGarageVehicleOption)
    .filter((vehicle): vehicle is GarageVehicleOption => vehicle !== null);
}
