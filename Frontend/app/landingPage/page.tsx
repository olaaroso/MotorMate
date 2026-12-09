import Link from "next/link";
import { ArrowRight, Car, Gauge, Wrench, Hammer, MapPin, ShieldCheck, Plus } from "lucide-react";

const features = [
  { icon: Gauge, title: "Stay ahead of repairs", description: "Get personalized maintenance predictions and estimated repair costs based on your vehicle." },
  { icon: Car, title: "Your digital garage", description: "Keep your vehicles, mileage and service history organized in one convenient place." },
  { icon: Hammer, title: "The right tools for the job", description: "Rent tools from other owners or list your own tools for your local community." },
  { icon: MapPin, title: "Find a mechanic", description: "Connect with nearby mechanics and manage service requests when you need a professional." },
];
const steps = [
  { title: "Add your vehicle", description: "Enter your VIN or vehicle details to build your digital garage." },
  { title: "Know what comes next", description: "Explore maintenance predictions and keep track of completed repairs." },
  { title: "Take care of it", description: "Find a mechanic or rent the tools you need to do it yourself." },
];
const primary = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#001F3F] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#003366] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#001F3F]";

export default function LandingPage() {
  return (
    <main className="min-h-screen bg-white font-sans text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <nav aria-label="Main navigation" className="mx-auto flex min-h-20 max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <Link href="/landingPage" className="inline-flex items-center gap-2 text-xl font-bold tracking-tight text-[#001F3F] sm:text-2xl">
            <span className="grid size-9 place-items-center rounded-xl bg-[#001F3F] text-white"><Car size={22} aria-hidden="true" /></span>MotorMate
          </Link>
          <div className="hidden items-center gap-8 text-sm font-medium text-slate-600 md:flex">
            <a href="#features" className="hover:text-[#001F3F]">Features</a><a href="#how-it-works" className="hover:text-[#001F3F]">How it works</a>
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            <Link href="/signin" className="inline-flex min-h-11 items-center px-1 text-sm font-semibold text-[#001F3F] sm:px-3">Log in</Link>
            <Link href="/signup" className="inline-flex min-h-11 items-center rounded-xl bg-[#001F3F] px-3 text-sm font-semibold text-white hover:bg-[#003366] sm:px-5">Sign up</Link>
          </div>
        </nav>
      </header>
      <section className="relative isolate overflow-hidden bg-[#001F3F] text-white">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,#174d80,transparent_65%)]" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 py-16 sm:px-8 sm:py-24 lg:grid-cols-2 lg:gap-16 lg:py-28">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-blue-100"><ShieldCheck size={15} /> Smarter vehicle ownership</span>
            <h1 className="mt-6 text-[clamp(2.6rem,6vw,4.8rem)] font-bold leading-[1.05] tracking-tight">Own the road.<br /><span className="text-blue-200">Not the worry.</span></h1>
            <p className="mt-6 max-w-lg text-base leading-7 text-slate-200 sm:text-lg">Know what your car needs before your next repair. Manage your garage, discover maintenance insights, rent tools and connect with mechanics — all in one place.</p>
            <div className="mt-8 flex flex-col gap-3 min-[420px]:flex-row">
              <Link href="/signup" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 py-3 font-semibold text-[#001F3F] transition hover:bg-blue-50">Get started <ArrowRight size={18} /></Link>
              <a href="#how-it-works" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-white/30 px-6 py-3 font-semibold text-white transition hover:bg-white/10">See how it works</a>
            </div>
            <p className="mt-5 text-sm text-blue-100">Built for everyday drivers and hands-on car owners.</p>
          </div>
          <div className="min-w-0 rounded-3xl border border-white/20 bg-white/10 p-2.5 shadow-2xl sm:p-4">
            <div className="rounded-2xl bg-white p-4 text-slate-900 sm:p-6">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-4"><div><p className="text-xs font-semibold uppercase tracking-wider text-slate-500">MotorMate / Overview</p><h2 className="mt-1 text-xl font-bold text-[#001F3F]">Your garage</h2></div><span className="rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-600">Demo</span></div>
              <div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-xl bg-slate-50 p-3"><Car size={19} className="text-[#001F3F]" /><p className="mt-2 text-2xl font-bold">1</p><p className="text-xs text-slate-600">Saved vehicle</p></div><div className="rounded-xl bg-amber-50 p-3"><Wrench size={19} className="text-amber-700" /><p className="mt-2 text-2xl font-bold">2</p><p className="text-xs text-slate-600">Maintenance alerts</p></div></div>
              <div className="mt-4 rounded-xl border border-slate-200 p-4"><div className="flex items-center gap-3"><span className="grid size-12 shrink-0 place-items-center rounded-xl bg-blue-50 text-[#001F3F]"><Car size={28} /></span><div className="min-w-0"><p className="font-bold">2021 Honda Civic</p><p className="text-xs text-slate-500">42,500 miles · Example vehicle</p></div></div><div className="mt-5 border-t border-slate-100 pt-4"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Upcoming maintenance</p><div className="mt-3 flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold">Engine oil</span><span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800">Review soon</span></div><div className="mt-3 h-2 rounded-full bg-slate-100"><div className="h-full w-3/4 rounded-full bg-amber-500" /></div><div className="mt-4 flex items-center justify-between gap-2 text-sm"><span>Brake pads</span><span className="text-slate-500">Monitor</span></div></div></div>
              <div className="mt-4 flex items-center gap-2 rounded-xl bg-blue-50 p-3 text-xs font-medium text-[#001F3F]"><Plus size={17} className="shrink-0" /> Add vehicles and track their maintenance in one place.</div>
            </div>
          </div>
        </div>
      </section>
      <section id="features" className="scroll-mt-8 bg-slate-50"><div className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-24"><p className="text-sm font-bold uppercase tracking-widest text-[#003366]">Everything you need</p><h2 className="mt-3 max-w-2xl text-3xl font-bold tracking-tight text-[#001F3F] sm:text-4xl">A better way to take care of your car.</h2><p className="mt-4 max-w-2xl leading-7 text-slate-600">From knowing what needs attention to getting the job done, MotorMate brings the essentials together.</p><div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{features.map(({icon: Icon, title, description}) => <article key={title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition motion-safe:hover:-translate-y-1 hover:shadow-md"><span className="grid size-12 place-items-center rounded-xl bg-blue-50 text-[#001F3F]"><Icon size={24} /></span><h3 className="mt-5 text-lg font-bold text-[#001F3F]">{title}</h3><p className="mt-2 text-sm leading-6 text-slate-600">{description}</p></article>)}</div></div></section>
      <section id="how-it-works" className="mx-auto max-w-7xl scroll-mt-8 px-5 py-16 sm:px-8 sm:py-24"><div className="text-center"><p className="text-sm font-bold uppercase tracking-widest text-[#003366]">How it works</p><h2 className="mt-3 text-3xl font-bold tracking-tight text-[#001F3F] sm:text-4xl">Three steps. Less guesswork.</h2></div><div className="mt-10 grid gap-8 md:grid-cols-3">{steps.map((step, index) => <article key={step.title} className="border-t border-slate-200 pt-6"><span className="text-sm font-bold tracking-widest text-[#003366]">0{index + 1}</span><h3 className="mt-3 text-xl font-bold text-[#001F3F]">{step.title}</h3><p className="mt-2 leading-7 text-slate-600">{step.description}</p></article>)}</div><div className="mt-14 flex flex-col items-start justify-between gap-6 rounded-3xl border border-blue-100 bg-blue-50 p-7 sm:p-10 md:flex-row md:items-center"><div><h2 className="text-2xl font-bold tracking-tight text-[#001F3F] sm:text-3xl">Ready for a smarter drive?</h2><p className="mt-2 text-slate-600">Start building your garage with MotorMate today.</p></div><Link href="/signup" className={primary + " w-full shrink-0 md:w-auto"}>Create your account <ArrowRight size={18} /></Link></div></section>
      <footer className="border-t border-slate-200"><div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-8 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-8"><div><p className="font-bold text-[#001F3F]">MotorMate</p><p className="mt-1">Your car. Your tools. Your peace of mind.</p></div><div className="flex flex-wrap gap-5"><Link href="/signin">Log in</Link><Link href="/signup">Sign up</Link><a href="#features">Features</a></div></div></footer>
    </main>
  );
}
