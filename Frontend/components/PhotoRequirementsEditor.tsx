"use client";
export type PhotoRequirement = { title: string; instructions: string };
export default function PhotoRequirementsEditor({value,onChange}:{value:PhotoRequirement[];onChange:(v:PhotoRequirement[])=>void}) {
  return <section className="mt-4 rounded-xl border bg-white p-4 space-y-3">
    <h2 className="font-bold text-[#001F3F]">Required Condition Photos</h2>
    <p className="text-sm text-gray-600">Specify each photo the borrower must take at pickup and return. Changes apply to new reservations only.</p>
    {value.map((r,i)=><div key={i} className="rounded-lg border p-3 space-y-2">
      <input required maxLength={100} aria-label={`Photo ${i+1} title`} placeholder="e.g. Front of drill" value={r.title} onChange={e=>onChange(value.map((x,j)=>j===i?{...x,title:e.target.value}:x))} className="w-full rounded border p-2"/>
      <textarea maxLength={500} aria-label={`Photo ${i+1} instructions`} placeholder="e.g. Show the chuck and any scratches" value={r.instructions} onChange={e=>onChange(value.map((x,j)=>j===i?{...x,instructions:e.target.value}:x))} className="w-full rounded border p-2"/>
      <button type="button" className="text-sm text-red-700" onClick={()=>onChange(value.filter((_,j)=>j!==i))}>Remove photo requirement</button>
    </div>)}
    <button type="button" disabled={value.length>=8} onClick={()=>onChange([...value,{title:"",instructions:""}])} className="rounded border px-3 py-2 text-sm font-semibold disabled:opacity-50">+ Add photo requirement</button>
  </section>;
}
