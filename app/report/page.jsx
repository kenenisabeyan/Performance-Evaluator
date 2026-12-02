'use client'
import { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, CheckCircle2 } from "lucide-react";

export default function PerformanceEvaluationCreate() {
  const [reportFile, setReportFile] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchReports() {
      try {
        const res = await fetch('/api/evaluations'); 
        if (!res.ok) throw new Error('Failed to fetch');
        const rawData = await res.json();
        const data = Array.isArray(rawData) ? rawData : [];
        
        const mappedData = data.map(ev => ({
          employeeEvaluation: {
            university: {
              name: 'ASTU',
              logo: '/image/astuLogo.png',
              contact: { phone: 'N/A', email: ev.evaluatee?.email || 'N/A' },
              department: ev.evaluatee?.department?.name || 'Department N/A'
            },
            evaluationDetails: {
              summary: ev.status.toUpperCase() + ' REPORT',
              term: ev.evaluationPeriod?.startDate ? new Date(ev.evaluationPeriod.startDate).getFullYear() : new Date().getFullYear()
            },
            employeeInfo: {
              name: `${ev.evaluatee?.firstName || ''} ${ev.evaluatee?.lastName || ''}`.trim() || 'Unknown',
              typeOfWork: ev.task?.category || 'Standard Review',
              jobType: ev.evaluationType,
              yearOfEvaluation: ev.evaluationPeriod?.endDate ? new Date(ev.evaluationPeriod.endDate).getFullYear() : new Date().getFullYear(),
              evaluationLeader: `${ev.evaluator?.firstName || ''} ${ev.evaluator?.lastName || ''}`.trim() || 'Unknown'
            },
            marks: {
              leaderMark70: ev.evaluationType === 'supervisor' ? ev.overallScore || 0 : '-',
              selfMark5: ev.evaluationType === 'self' ? ev.overallScore || 0 : '-',
              leaderMark10: '-',
              peerMark15: ev.evaluationType === 'peer' ? ev.overallScore || 0 : '-'
            },
            summary: ev.strengths && ev.strengths.length > 0 
              ? `Strengths: ${ev.strengths.join(', ')}. ${ev.areasForImprovement ? `Areas for Improvement: ${ev.areasForImprovement.join(', ')}` : ''}`
              : 'No detailed summary provided.'
          }
        }));

        setReportFile(mappedData);
      } catch (err) {
        console.error(err);
        setReportFile([]);
      }
      setLoading(false);
    }
    fetchReports();
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#030712]">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-800 border-t-sky-500"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#030712] text-white font-sans pb-24 relative overflow-hidden">
      {/* Dynamic Background */}
      <div className="absolute top-0 left-0 w-full h-full overflow-hidden -z-10 pointer-events-none">
        <div className="absolute -top-[10%] -left-[10%] w-[40%] h-[50%] bg-indigo-600/10 blur-[120px] rounded-full mix-blend-screen" />
        <div className="absolute top-[30%] -right-[10%] w-[30%] h-[40%] bg-violet-600/10 blur-[120px] rounded-full mix-blend-screen" />
      </div>

      {/* Top Nav */}
      <nav className="border-b border-white/10 bg-[#0f172a]/80 backdrop-blur-md fixed top-0 w-full z-50 h-16 flex items-center px-6">
        <Link href="/" className="flex items-center gap-2 text-slate-300 hover:text-white transition">
          <ArrowLeft className="w-5 h-5" />
          <span className="font-semibold tracking-wide">Back to Home</span>
        </Link>
        <div className="ml-auto font-bold tracking-wide text-white">Performance Reports</div>
      </nav>

      <div className="max-w-5xl mx-auto px-6 pt-28">
        {reportFile.map((user, index) => (
          <form
            key={index}
            action="/api/evaluations"
            method="GET"
            className="relative bg-slate-950/50 backdrop-blur-xl w-full border border-white/10 rounded-[2rem] shadow-2xl overflow-hidden mb-10 group"
          >
            {/* Form Glow Effect */}
            <div className="absolute inset-0 bg-gradient-to-br from-indigo-500/5 to-transparent rounded-[2rem] pointer-events-none" />

            {/* Header Section */}
            <div className="bg-gradient-to-r from-slate-900 to-[#0f172a] text-white text-center p-8 border-b border-white/10 relative">
              <div className="absolute top-4 right-4 bg-sky-500/20 text-sky-400 border border-sky-500/30 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider">
                Official Document
              </div>
              <div className="bg-slate-950 p-2 w-24 h-24 rounded-full mx-auto mb-4 border border-white/10 shadow-[0_0_20px_rgba(56,189,248,0.15)] flex items-center justify-center">
                <Image
                  src={user.employeeEvaluation?.university?.logo || '/image/astuLogo.png'}
                  height={80}
                  width={80}
                  alt="ASTU Logo"
                  className="w-full h-full object-contain rounded-full"
                  onError={(e) => { e.target.src = '/image/astuLogo.png' }}
                />
              </div>
              <h1 className="text-3xl font-extrabold tracking-tight text-white">{user.employeeEvaluation?.university?.name || 'ASTU'}</h1>
              <p className="text-slate-400 mt-2 text-sm font-medium">
                1888 &nbsp;|&nbsp;
                {user.employeeEvaluation?.university?.contact?.phone || 'N/A'} &nbsp;|&nbsp;
                {user.employeeEvaluation?.university?.contact?.email || 'N/A'}
              </p>
              <p className="inline-flex mt-3 items-center rounded-full bg-indigo-500/10 px-3 py-1 text-xs font-semibold text-indigo-300">
                {user.employeeEvaluation?.university?.department || 'Department N/A'}
              </p>
            </div>

            {/* Sub-header Banner */}
            <div className="grid grid-cols-2 border-b border-white/5 bg-white/5 backdrop-blur-md">
              <div className="p-4 text-center font-bold text-slate-300 border-r border-white/5">
                {user.employeeEvaluation.evaluationDetails.summary}
              </div>
              <div className="p-4 text-center font-bold text-sky-400">
                {user.employeeEvaluation.evaluationDetails.term}
              </div>
            </div>

            {/* Main Info Grid */}
            <div className="p-8 border-b border-white/5 grid md:grid-cols-2 gap-6 relative z-10">
              {[
                { label: "Employee Name", value: user.employeeEvaluation.employeeInfo.name },
                { label: "Type of Work", value: user.employeeEvaluation.employeeInfo.typeOfWork },
                { label: "Job Type", value: user.employeeEvaluation.employeeInfo.jobType },
                { label: "Evaluation Year", value: user.employeeEvaluation.employeeInfo.yearOfEvaluation },
              ].map((field, idx) => (
                <div key={idx}>
                  <label className="block mb-2 text-xs uppercase tracking-wider font-semibold text-slate-400">{field.label}</label>
                  <div className="w-full px-4 py-3 bg-slate-900 border border-white/10 rounded-xl text-slate-200 font-medium">
                    {field.value}
                  </div>
                </div>
              ))}
              <div className="md:col-span-2">
                <label className="block mb-2 text-xs uppercase tracking-wider font-semibold text-slate-400">Evaluation Leader</label>
                <div className="w-full px-4 py-3 bg-slate-900 border border-white/10 rounded-xl text-slate-200 font-medium">
                  {user.employeeEvaluation.employeeInfo.evaluationLeader}
                </div>
              </div>
            </div>

            {/* Marks Grid */}
            <div className="p-8 border-b border-white/5 bg-white/5 grid md:grid-cols-4 gap-6 relative z-10">
              {[
                { label: "Leader (70%)", value: user.employeeEvaluation.marks.leaderMark70 },
                { label: "Self (5%)", value: user.employeeEvaluation.marks.selfMark5 },
                { label: "Behavior (10%)", value: user.employeeEvaluation.marks.leaderMark10 },
                { label: "Peer (15%)", value: user.employeeEvaluation.marks.peerMark15 },
              ].map((mark, idx) => (
                <div key={idx}>
                  <label className="block mb-2 text-xs uppercase tracking-wider font-semibold text-slate-400">{mark.label}</label>
                  <div className="w-full px-4 py-4 bg-slate-900 border border-white/10 rounded-xl text-sky-400 font-bold text-center text-2xl shadow-inner shadow-black/50">
                    {mark.value}
                  </div>
                </div>
              ))}
            </div>

            {/* Summary & Signatures */}
            <div className="p-8 relative z-10">
              <label className="block mb-2 text-xs uppercase tracking-wider font-semibold text-slate-400">Evaluation Summary</label>
              <div className="w-full px-4 py-4 bg-slate-900 border border-white/10 rounded-xl text-slate-300 font-medium min-h-[80px] mb-8 leading-relaxed">
                {user.employeeEvaluation.summary}
              </div>

              <div className="grid md:grid-cols-3 gap-6 bg-slate-900/50 p-6 rounded-[1.5rem] border border-white/10 shadow-lg">
                <div>
                  <label className="block mb-2 text-xs uppercase tracking-wider font-semibold text-slate-400">Approver Name</label>
                  <input type="text" name="approverName" className="w-full px-4 py-3 bg-slate-950 border border-white/10 rounded-xl text-white placeholder-slate-600 focus:ring-2 focus:ring-sky-500 outline-none transition" required placeholder="Full Name" />
                </div>
                <div>
                  <label className="block mb-2 text-xs uppercase tracking-wider font-semibold text-slate-400">Digital Signature</label>
                  <input type="text" name="approverSign" className="w-full px-4 py-3 bg-slate-950 border border-white/10 rounded-xl text-white placeholder-slate-600 focus:ring-2 focus:ring-sky-500 outline-none transition" required placeholder="Type initials" />
                </div>
                <div>
                  <label className="block mb-2 text-xs uppercase tracking-wider font-semibold text-slate-400">Approval Date</label>
                  <input type="date" name="approverDate" className="w-full px-4 py-3 bg-slate-950 border border-white/10 rounded-xl text-white focus:ring-2 focus:ring-sky-500 outline-none transition [color-scheme:dark]" required />
                </div>
              </div>
            </div>

            {/* Footer Action */}
            <div className="p-6 bg-slate-900/80 text-right border-t border-white/5 relative z-10">
              <button type="submit" className="inline-flex items-center justify-center bg-sky-500 text-white px-8 py-4 rounded-xl font-bold hover:bg-sky-400 hover:shadow-[0_0_30px_rgba(14,165,233,0.3)] transition-all transform hover:-translate-y-0.5">
                <CheckCircle2 className="w-5 h-5 mr-2" />
                Submit Official Evaluation
              </button>
            </div>
          </form>
        ))}
      </div>
    </div>
  );
}