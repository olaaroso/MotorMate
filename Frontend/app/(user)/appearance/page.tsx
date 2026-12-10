"use client";
import { useSyncExternalStore } from "react";
import { Sun, Moon, Monitor, Check } from "lucide-react";
import { readAppearance, saveAppearance, subscribeAppearance, type Appearance } from "@/lib/appearance";

const choices = [
  { value: "light", label: "Light", icon: Sun, detail: "Keep the original MotorMate look." },
  { value: "dark", label: "Dark", icon: Moon, detail: "Use darker backgrounds and softer contrast." },
  { value: "system", label: "System", icon: Monitor, detail: "Follow your device’s appearance setting." },
] as const;

function Preview({ mode }: { mode: Appearance }) {
  return <div className="mm-theme-preview" aria-hidden="true">
    <svg viewBox="0 0 210 120" className="w-full rounded-xl" role="presentation">
      <rect width="210" height="120" rx="8" fill={mode === "dark" ? "#171b22" : "#eef2f7"}/>
      <rect width="46" height="120" rx="8" fill={mode === "dark" ? "#1d2430" : "#001f3f"}/>
      {[18,36,54,72,90].map(y => <rect key={y} x="9" y={y} width="28" height="5" rx="2" fill="#94a3b8"/>)}
      <rect x="56" y="10" width="143" height="12" rx="3" fill={mode === "dark" ? "#3b4553" : "#cbd5e1"}/>
      {[0,1,2,3].map(i => {const dark=mode==="dark" || (mode==="system" && i%2===1); const x=56+(i%2)*73; const y=30+Math.floor(i/2)*41;return <g key={i}><rect x={x} y={y} width="70" height="35" rx="5" fill={dark?"#242a33":"white"}/><rect x={x+7} y={y+8} width="42" height="5" rx="2" fill={dark?"#cbd5e1":"#475569"}/><rect x={x+7} y={y+19} width="50" height="4" rx="2" fill="#94a3b8"/></g>})}
    </svg>
  </div>;
}
export default function AppearancePage() {
  const selected = useSyncExternalStore(subscribeAppearance, readAppearance, () => "light" as Appearance);
  return <div className="mx-auto max-w-5xl px-4 py-8 sm:px-8">
    <h1 className="text-3xl font-bold text-slate-900">Appearance</h1>
    <p className="mt-2 text-sm text-slate-600">Customize how MotorMate looks on this device.</p>
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
      <h2 className="text-lg font-semibold text-slate-900">Color theme</h2>
      <p className="mt-1 text-sm text-slate-500">Your selection is applied immediately and saved in this browser.</p>
      <fieldset className="mt-5 grid gap-4 sm:grid-cols-3">
        <legend className="sr-only">Select color theme</legend>
        {choices.map(({value,label,icon: Icon,detail}) => <label key={value} className={`relative flex cursor-pointer flex-col gap-3 rounded-2xl border-2 p-3 transition focus-within:ring-2 focus-within:ring-blue-500 ${selected===value?"border-blue-500":"border-slate-200"}`}>
          <input type="radio" name="appearance" value={value} checked={selected===value} onChange={()=>saveAppearance(value)} className="sr-only"/>
          <Preview mode={value}/>
          <span className="flex items-center gap-2 font-semibold text-slate-900"><Icon size={18}/>{label}{selected===value && <Check size={18} className="ml-auto text-blue-500"/>}</span>
          <span className="text-sm text-slate-500">{detail}</span>
        </label>)}
      </fieldset>
    </section>
  </div>;
}
