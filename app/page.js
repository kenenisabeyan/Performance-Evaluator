import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, BarChart2, Users, Target, ShieldCheck, Lock } from 'lucide-react';
import Footer from './employee/footer/Footer';
import { ThemeToggle } from '@/components/ThemeToggle';
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";

export default async function Home() {
  const session = await getServerSession(authOptions);
  const isSignedIn = !!session;
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#030712] dark:text-white selection:bg-indigo-500/30 overflow-hidden relative font-sans transition-colors duration-300">
      {/* Dynamic Background Gradients */}
      <div className="absolute top-0 left-0 w-full h-full overflow-hidden -z-10 pointer-events-none">
        <div className="absolute -top-[20%] -left-[10%] w-[50%] h-[50%] bg-indigo-600/10 dark:bg-indigo-600/20 blur-[140px] rounded-full mix-blend-multiply dark:mix-blend-screen" />
        <div className="absolute top-[20%] -right-[10%] w-[40%] h-[60%] bg-violet-600/5 dark:bg-violet-600/10 blur-[140px] rounded-full mix-blend-multiply dark:mix-blend-screen" />
        <div className="absolute -bottom-[20%] left-[20%] w-[60%] h-[50%] bg-blue-600/10 dark:bg-blue-600/10 blur-[140px] rounded-full mix-blend-multiply dark:mix-blend-screen" />
      </div>

      {/* Navigation */}
      <nav className="border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#0f172a]/80 backdrop-blur-md fixed top-0 left-0 w-full z-50 shadow-sm dark:shadow-lg transition-colors duration-300">
        <div className="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <div className="relative h-11 w-11 overflow-hidden rounded-full shadow-sm dark:shadow-[0_20px_80px_rgba(56,189,248,0.18)] bg-white dark:bg-slate-950/90 border border-slate-200 dark:border-white/10">
              <Image
                src="/image/astuLogo.png"
                alt="PerformCore logo"
                width={44}
                height={44}
                className="object-cover w-full h-full"
              />
            </div>
          </div>

          <div className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600 dark:text-slate-300">
            <Link href="#features" className="hover:text-indigo-600 dark:hover:text-white transition-colors">Features</Link>
            <Link href="#overview" className="hover:text-indigo-600 dark:hover:text-white transition-colors">Overview</Link>
            <Link href={isSignedIn ? "/report" : "/auth/login"} className="flex items-center gap-1 hover:text-indigo-600 dark:hover:text-white transition-colors">
              Reports {!isSignedIn && <Lock className="w-3 h-3 opacity-70" />}
            </Link>
            <Link href={isSignedIn ? "/employee/profile" : "/auth/login"} className="flex items-center gap-1 hover:text-indigo-600 dark:hover:text-white transition-colors">
              Profile {!isSignedIn && <Lock className="w-3 h-3 opacity-70" />}
            </Link>
          </div>

          <div className="flex items-center gap-3">
            <ThemeToggle />
            {!isSignedIn ? (
              <>
                <Link
                  href="/auth/login"
                  className="hidden sm:block px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-white transition-colors"
                >
                  Sign In
                </Link>
                <Link
                  href="/auth/login"
                  className="inline-flex items-center px-5 py-2 text-sm font-semibold bg-gradient-to-r from-sky-500 to-indigo-500 text-white rounded-full shadow-md dark:shadow-[0_20px_60px_rgba(56,189,248,0.24)] transition-transform duration-300 hover:-translate-y-0.5"
                >
                  Get Started
                </Link>
              </>
            ) : (
              <Link
                href={
                  session.user?.role === 'admin' ? '/admin/dashboard' :
                  session.user?.role === 'team-leader' ? '/team-leader/dashboard' :
                  '/employee/employee-dashboard'
                }
                className="inline-flex items-center px-5 py-2 text-sm font-semibold bg-gradient-to-r from-emerald-500 to-teal-500 text-white rounded-full shadow-md transition-transform duration-300 hover:-translate-y-0.5"
              >
                Dashboard
              </Link>
            )}
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <main className="max-w-7xl mx-auto px-6 pt-32 pb-24">
        <div className="animate-in fade-in slide-in-from-bottom-4 duration-1000">
          <div className="relative overflow-hidden rounded-[2rem] border border-slate-200 dark:border-white/10 bg-white/80 dark:bg-slate-950/80 p-10 shadow-xl dark:shadow-[0_40px_120px_rgba(15,23,42,0.4)] backdrop-blur-xl transition-colors duration-300">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,_rgba(79,70,229,0.05),transparent_18%),radial-gradient(circle_at_bottom_right,_rgba(14,165,233,0.05),transparent_20%)] dark:bg-[radial-gradient(circle_at_top_left,_rgba(79,70,229,0.25),transparent_18%),radial-gradient(circle_at_bottom_right,_rgba(14,165,233,0.18),transparent_20%)]" />
            <div className="relative text-center">
              <p className="mx-auto inline-flex items-center gap-3 rounded-full bg-slate-100 dark:bg-slate-900/90 px-4 py-2 text-sm font-semibold uppercase tracking-[0.2em] text-indigo-600 dark:text-sky-300 shadow-sm dark:shadow-[0_10px_30px_rgba(14,165,233,0.14)] transition-colors duration-300">
                Modern employee evaluations
              </p>
              <h1 className="mt-10 text-5xl md:text-7xl font-extrabold tracking-tight text-slate-900 dark:text-white transition-colors duration-300">
                Elevate your team&apos;s <br className="hidden md:inline" />
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-sky-500 via-violet-500 to-indigo-500 dark:from-sky-400 dark:via-violet-400 dark:to-indigo-400">
                  true potential
                </span>
              </h1>
              <p className="mx-auto mt-6 max-w-3xl text-base md:text-xl text-slate-600 dark:text-slate-300 leading-relaxed transition-colors duration-300">
                A modern performance platform built for clear feedback, faster goals, and smarter growth conversations. Designed to look stunning and feel intuitive for every team.
              </p>

              <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
                <Link
                  href="/auth/login"
                  className="group inline-flex items-center justify-center rounded-full bg-sky-500 px-9 py-4 text-sm font-semibold text-white shadow-lg dark:shadow-[0_20px_60px_rgba(56,189,248,0.25)] transition duration-300 hover:bg-sky-600 dark:hover:bg-sky-400"
                >
                  Get started
                  <ArrowRight className="ml-3 h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
                </Link>
                <Link
                  href="/auth/login"
                  className="inline-flex items-center justify-center rounded-full border border-slate-300 dark:border-slate-700 bg-white/50 dark:bg-white/5 px-9 py-4 text-sm font-semibold text-slate-700 dark:text-slate-100 transition duration-300 hover:border-slate-400 dark:hover:border-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
                >
                  Learn more
                </Link>
              </div>

              <div className="mt-10 grid gap-4 sm:grid-cols-3 text-left">
                {[
                  { label: 'Faster reviews', value: '3x quicker process' },
                  { label: 'Smart goals', value: 'Aligned with outcomes' },
                  { label: 'Team clarity', value: 'Feedback everyone trusts' }
                ].map((item) => (
                  <div key={item.label} className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white/50 dark:bg-white/5 p-5 backdrop-blur-md transition-colors duration-300">
                    <p className="text-sm uppercase tracking-[0.2em] text-indigo-500 dark:text-slate-400 mb-3 font-bold dark:font-normal">{item.label}</p>
                    <p className="text-lg font-semibold text-slate-900 dark:text-white">{item.value}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <section id="overview" className="mt-20 rounded-[2rem] border border-slate-200 dark:border-white/10 bg-white/60 dark:bg-slate-950/75 p-10 shadow-lg dark:shadow-[0_30px_80px_rgba(15,23,42,0.4)] backdrop-blur-xl transition-colors duration-300">
          <div className="grid gap-10 lg:grid-cols-[1fr_1.2fr] items-center">
            <div className="space-y-6">
              <span className="inline-flex items-center rounded-full bg-sky-100 dark:bg-sky-500/10 px-4 py-2 text-sm font-bold dark:font-semibold text-sky-700 dark:text-sky-300">Why PerformCore</span>
              <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white transition-colors duration-300">A smarter way to manage performance and keep every team aligned.</h2>
              <p className="max-w-xl text-slate-600 dark:text-slate-400 leading-relaxed transition-colors duration-300">From self-review flows to peer feedback and executive dashboards, PerformCore makes every evaluation easy to complete and simple to understand.</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {[
                { title: 'High visibility', desc: 'Real-time progress for goals, reviews, and feedback in one place.' },
                { title: 'Clear scoring', desc: 'Intuitive evaluation metrics that every user can follow with confidence.' },
                { title: 'Flexible workflows', desc: 'Support for self, peer, and manager reviews without friction.' },
                { title: 'Instant insights', desc: 'Actionable summaries and export-ready data for faster decisions.' }
              ].map((item) => (
                <div key={item.title} className="rounded-3xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-white/10 p-6 shadow-sm dark:shadow-none transition-colors duration-300">
                  <p className="text-sm font-bold dark:font-semibold uppercase tracking-[0.2em] text-indigo-500 dark:text-slate-400 mb-3">{item.title}</p>
                  <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Feature Highlights Grid */}
        <div id="features" className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-32 text-left animate-in fade-in slide-in-from-bottom-8 duration-1000 delay-200">
          {[
            {
              icon: Target,
              title: "Goal Alignment",
              desc: "Ensure every team member's objectives seamlessly align perfectly with broader company milestones.",
              color: "text-blue-600 dark:text-blue-400",
              bg: "bg-blue-100 dark:bg-blue-500/10",
              border: "hover:border-blue-300 dark:hover:border-blue-500/30"
            },
            {
              icon: Users,
              title: "360° Feedback",
              desc: "Foster a culture of continuous growth with peer evaluations, self-reviews, and comprehensive assessments.",
              color: "text-indigo-600 dark:text-indigo-400",
              bg: "bg-indigo-100 dark:bg-indigo-500/10",
              border: "hover:border-indigo-300 dark:hover:border-indigo-500/30"
            },
            {
              icon: ShieldCheck,
              title: "Unbiased Analytics",
              desc: "Leverage intelligent insights to identify top performers and areas for improvement objectively.",
              color: "text-violet-600 dark:text-violet-400",
              bg: "bg-violet-100 dark:bg-violet-500/10",
              border: "hover:border-violet-300 dark:hover:border-violet-500/30"
            }
          ].map((feature, idx) => (
            <div key={idx} className={`p-8 rounded-2xl bg-white/60 dark:bg-white/5 border border-slate-200 dark:border-white/10 shadow-sm dark:shadow-none backdrop-blur-sm hover:bg-white dark:hover:bg-white/[0.08] transition-all duration-300 relative group overflow-hidden hover:-translate-y-1 ${feature.border}`}>
              <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-br from-slate-100 dark:from-white/[0.03] to-transparent rounded-bl-full -z-10 group-hover:scale-125 transition-transform duration-500"></div>
              <div className={`w-14 h-14 rounded-xl ${feature.bg} flex items-center justify-center mb-6 transition-colors duration-300`}>
                <feature.icon className={`w-7 h-7 ${feature.color}`} />
              </div>
              <h3 className="text-xl font-bold dark:font-semibold text-slate-900 dark:text-white mb-3 transition-colors duration-300">{feature.title}</h3>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed text-sm transition-colors duration-300">
                {feature.desc}
              </p>
            </div>
          ))}
        </div>

        {/* Reports Section */}
        <section id="reports" className="mt-32 relative">
            <div className="absolute inset-0 bg-gradient-to-b from-indigo-100 dark:from-indigo-500/5 to-transparent rounded-[3rem] -z-10 transition-colors duration-300" />
            <div className="text-center mb-16">
              <span className="inline-flex items-center rounded-full bg-violet-100 dark:bg-violet-500/10 px-4 py-2 text-sm font-bold dark:font-semibold text-violet-700 dark:text-violet-300 mb-4 transition-colors duration-300">Deep Analytics</span>
              <h2 className="text-3xl md:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white mb-6 transition-colors duration-300">Actionable Reports for Leaders</h2>
              <p className="max-w-2xl mx-auto text-slate-600 dark:text-slate-400 text-lg transition-colors duration-300">
                Transform raw evaluation data into meaningful insights. Our reporting suite provides clear visualizations of team performance, skill gaps, and historical growth trends.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-8 items-center">
              <div className="space-y-8 pl-8 border-l border-slate-300 dark:border-white/10 transition-colors duration-300">
                {[
                  { title: "Department Rollups", desc: "Compare performance metrics across different teams and departments effortlessly." },
                  { title: "Historical Tracking", desc: "Monitor employee growth over multiple review cycles to identify top talent." },
                  { title: "Export & Share", desc: "Generate PDF or CSV reports instantly for board meetings or 1-on-1s." }
                ].map((item, idx) => (
                  <div key={idx} className="relative">
                    <div className="absolute -left-[33px] top-1 h-2 w-2 rounded-full bg-violet-500 dark:bg-violet-400 transition-colors duration-300" />
                    <h4 className="text-xl font-bold text-slate-900 dark:text-white mb-2 transition-colors duration-300">{item.title}</h4>
                    <p className="text-slate-600 dark:text-slate-400 transition-colors duration-300">{item.desc}</p>
                  </div>
                ))}
              </div>
              <div className="relative h-[300px] w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 p-6 shadow-xl dark:shadow-2xl overflow-hidden group transition-colors duration-300">
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_rgba(139,92,246,0.05),transparent_60%)] dark:bg-[radial-gradient(circle_at_center,_rgba(139,92,246,0.15),transparent_60%)] transition-colors duration-300" />
                <div className="flex h-full items-end justify-between gap-2 px-4 pb-4 relative z-10">
                  {[40, 70, 45, 90, 65, 80, 55].map((h, i) => (
                    <div key={i} className="w-full bg-gradient-to-t from-violet-500 to-indigo-400 dark:from-violet-600 dark:to-indigo-400 rounded-t-md transition-all duration-500 group-hover:from-violet-400 group-hover:to-indigo-300 dark:group-hover:from-violet-500 dark:group-hover:to-indigo-300 shadow-sm" style={{ height: `${h}%` }} />
                  ))}
                </div>
              </div>
            </div>
          </section>

        {/* Profile Section */}
        <section id="profile" className="mt-32">
            <div className="grid gap-12 lg:grid-cols-2 items-center">
              <div className="order-2 lg:order-1 relative rounded-[2rem] border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 p-8 shadow-xl dark:shadow-2xl transition-colors duration-300">
                <div className="flex items-center gap-6 mb-8">
                  <div className="h-20 w-20 rounded-full bg-gradient-to-br from-sky-400 to-indigo-500 p-1 shadow-md">
                    <div className="h-full w-full rounded-full bg-white dark:bg-slate-950 flex items-center justify-center transition-colors duration-300">
                      <Users className="w-8 h-8 text-sky-500 dark:text-sky-400" />
                    </div>
                  </div>
                  <div>
                    <h3 className="text-2xl font-bold text-slate-900 dark:text-white transition-colors duration-300">Employee Dashboard</h3>
                    <p className="text-slate-500 dark:text-slate-400 transition-colors duration-300">Personalized workspace</p>
                  </div>
                </div>
                <div className="space-y-4">
                  <div className="h-12 w-full rounded-lg bg-slate-50 dark:bg-white/5 border border-slate-100 dark:border-white/5 flex items-center px-4 transition-colors duration-300"><div className="w-1/3 h-2 bg-slate-300 dark:bg-slate-700 rounded-full transition-colors duration-300" /></div>
                  <div className="h-12 w-full rounded-lg bg-slate-50 dark:bg-white/5 border border-slate-100 dark:border-white/5 flex items-center px-4 transition-colors duration-300"><div className="w-1/2 h-2 bg-slate-300 dark:bg-slate-700 rounded-full transition-colors duration-300" /></div>
                  <div className="h-12 w-full rounded-lg bg-slate-50 dark:bg-white/5 border border-slate-100 dark:border-white/5 flex items-center px-4 transition-colors duration-300"><div className="w-2/5 h-2 bg-slate-300 dark:bg-slate-700 rounded-full transition-colors duration-300" /></div>
                </div>
              </div>
              <div className="order-1 lg:order-2 space-y-6">
                <span className="inline-flex items-center rounded-full bg-blue-100 dark:bg-blue-500/10 px-4 py-2 text-sm font-bold dark:font-semibold text-blue-700 dark:text-blue-300 transition-colors duration-300">Unified Profiles</span>
                <h2 className="text-3xl md:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white transition-colors duration-300">Your Career Journey, Centralized</h2>
                <p className="text-slate-600 dark:text-slate-400 text-lg leading-relaxed transition-colors duration-300">
                  Empower your workforce with personalized profiles. Employees can track their own goals, submit self-evaluations, and view constructive feedback from peers and managers all in one secure space.
                </p>
                <ul className="space-y-3 pt-4">
                  {['Self-Service Evaluations', 'Peer Review Assignments', 'Direct Manager Feedback'].map((feature, i) => (
                    <li key={i} className="flex items-center gap-3 text-slate-700 dark:text-slate-300 transition-colors duration-300">
                      <div className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-100 dark:bg-sky-500/20 text-sky-600 dark:text-sky-400 transition-colors duration-300">✓</div>
                      {feature}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

        {/* CTA Section */}
        <section id="get-started" className="mt-32 mb-10 text-center animate-in fade-in slide-in-from-bottom-8 duration-1000 delay-300">
          <div className="relative rounded-[3rem] border border-slate-200 dark:border-white/10 bg-gradient-to-br from-indigo-50 via-white to-sky-50 dark:from-indigo-900/40 dark:via-slate-900 dark:to-sky-900/40 p-16 shadow-2xl dark:shadow-[0_40px_100px_rgba(14,165,233,0.15)] overflow-hidden transition-colors duration-300">
            <div className="absolute inset-0 bg-[url('/noise.png')] opacity-10 dark:opacity-20 mix-blend-overlay" />
            <div className="relative z-10">
              <h2 className="text-4xl md:text-6xl font-extrabold text-slate-900 dark:text-white mb-6 transition-colors duration-300">Ready to transform your team?</h2>
              <p className="text-lg text-slate-600 dark:text-slate-300 mb-10 max-w-2xl mx-auto transition-colors duration-300">
                Join thousands of administrators using our exact performance evaluation system to build stronger, more aligned organizations.
              </p>
              <div className="flex flex-col sm:flex-row gap-4 justify-center">
                <Link href="/auth/login" className="inline-flex items-center justify-center rounded-full bg-sky-500 px-8 py-4 text-sm font-bold text-white transition hover:bg-sky-600 dark:hover:bg-sky-400 hover:scale-105 shadow-lg dark:shadow-[0_0_40px_rgba(14,165,233,0.4)]">
                  Get Started Now
                </Link>
                <Link href="/auth/login" className="inline-flex items-center justify-center rounded-full border border-slate-300 dark:border-slate-600 bg-white dark:bg-transparent px-8 py-4 text-sm font-bold text-slate-700 dark:text-white transition hover:bg-slate-50 dark:hover:bg-white/5 shadow-sm dark:shadow-none">
                  Sign In to Dashboard
                </Link>
              </div>
            </div>
          </div>
        </section>
        
        {/* Decorative Bottom Glow */}
        <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-indigo-500/20 dark:via-indigo-500/50 to-transparent transition-colors duration-300"></div>
      </main>

      <Footer />
    </div>
  );
}
