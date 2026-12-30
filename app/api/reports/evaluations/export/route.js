import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import { apiError, handleApiError, requireAuth } from '@/lib/authz';
import { getCorrelationId, recordAudit } from '@/lib/audit';
import { createCsvReadableStream } from '@/lib/reports/csvExport';
import { renderEvaluationPdfBuffer } from '@/lib/reports/pdfRenderer';
import {
  getEmployeeEvaluationSummary,
  getOrgAnalyticsSummary,
} from '@/lib/reports/analyticsService';

const EXPORT_CSV_COLUMNS = [
  { header: 'Cycle Code', key: 'cycleCode' },
  { header: 'Cycle Name', key: 'cycleName' },
  { header: 'Employee ID', key: 'employeeId' },
  { header: 'Employee Name', key: 'employeeName' },
  { header: 'Department (Launch Snapshot)', key: 'departmentName' },
  { header: 'Team (Launch Snapshot)', key: 'teamName' },
  { header: 'Category', key: 'employeeCategory' },
  { header: 'Template', key: 'templateKey' },
  { header: 'Workflow Status', key: 'overallStatus' },
  { header: 'Acknowledged', accessor: (r) => (r.acknowledged ? 'Yes' : 'No') },
  {
    header: 'Composite Score (%)',
    accessor: (r) => (r.compositeScore !== null && r.compositeScore !== undefined ? r.compositeScore : ''),
  },
  {
    header: 'Performance Band',
    accessor: (r) => r.performanceBand || 'Unconfigured (DEC-07)',
  },
  { header: 'Appeal Status', key: 'appealStatus' },
  { header: 'Calculated At', key: 'calculatedAt' },
];

async function handleExport(request, paramsObj) {
  const auth = await requireAuth();
  if (!auth.ok) return auth.response;

  const format = String(paramsObj.format || 'pdf').toLowerCase();
  const reportScope = String(paramsObj.scope || 'summary').toLowerCase();
  const targetUserId = paramsObj.userId || null;
  const cycleId = paramsObj.cycleId || null;
  const departmentId = paramsObj.departmentId || null;
  const teamId = paramsObj.teamId || null;
  const language = String(paramsObj.lang || 'bilingual').toLowerCase();

  if (!['pdf', 'csv'].includes(format)) {
    return apiError(400, 'format must be pdf or csv');
  }
  if (!['summary', 'employee'].includes(reportScope)) {
    return apiError(400, 'scope must be summary or employee');
  }

  await connectDB();
  const correlationId = getCorrelationId(request);

  if (reportScope === 'employee') {
    const resolvedUserId = targetUserId || auth.user._id.toString();
    const res = await getEmployeeEvaluationSummary({
      actor: auth.user,
      targetUserId: resolvedUserId,
      cycleId,
    });
    if (!res.ok) return res.response;

    const { employee, cycles, crossCycleTrends, legacyV1Archive } = res.data;

    await recordAudit({
      actor: auth.user,
      action: 'EVALUATION_REPORT_EXPORTED',
      targetEntity: 'User',
      targetId: employee._id,
      summary: `Exported employee evaluation ${format.toUpperCase()} transcript`,
      changes: { after: { format, scope: 'employee', cycleId: cycleId || null } },
      correlationId,
    });

    if (format === 'csv') {
      const empCsvRows = cycles.map((c) => ({
        cycleCode: c.cycle?.code || '',
        cycleName: c.cycle?.name || '',
        employeeId: employee.employeeId || '',
        employeeName: `${employee.firstName} ${employee.lastName}`.trim(),
        departmentName: c.orgSnapshot?.departmentName || employee.department || '',
        teamName: c.orgSnapshot?.teamName || employee.team || '',
        employeeCategory: c.orgSnapshot?.employeeCategory || employee.employeeCategory || '',
        templateKey: c.template?.templateKey || '',
        overallStatus: c.overallStatus,
        acknowledged: c.acknowledged,
        compositeScore: c.compositeScore,
        performanceBand: c.performanceBand,
        appealStatus: c.appeal?.status || 'none',
        calculatedAt: c.finalScoreSummary?.calculatedAt || '',
      }));

      const stream = createCsvReadableStream({
        columns: EXPORT_CSV_COLUMNS,
        rowChunksAsyncIterable: (async function* () {
          const chunkSize = 100;
          for (let i = 0; i < empCsvRows.length; i += chunkSize) {
            yield empCsvRows.slice(i, i + chunkSize);
          }
        })(),
        includeBom: true,
      });

      return new NextResponse(stream, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="astu-employee-transcript-${employee.employeeId || employee._id}.csv"`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store, private',
        },
      });
    }

    const pdfTitle =
      language === 'en'
        ? 'ASTU Employee Performance Evaluation Transcript'
        : 'ASTU Performance Transcript / የሰራተኛ የአፈጻጸም ግምገማ መግለጫ';

    const latestCycle = cycles[0] || null;
    const componentRows = (latestCycle?.componentEvaluations || []).map((ev) => ({
      component: `${ev.componentKey || ev.evaluationType} (${ev.evaluationType})`,
      status: ev.status,
      score: ev.overallScore !== null && ev.overallScore !== undefined ? `${ev.overallScore}%` : '—',
      weight:
        ev.configSnapshot?.componentWeight !== undefined ? `${ev.configSnapshot.componentWeight}%` : '—',
    }));

    const pdfBuffer = await renderEvaluationPdfBuffer({
      title: pdfTitle,
      subtitle: 'Adama Science and Technology University (ASTU) | Authorized Evaluation Record',
      metadataPairs: [
        {
          label: 'Employee Name / ስም',
          value: `${employee.firstName || ''} ${employee.lastName || ''}`.trim(),
        },
        { label: 'Employee ID / መለያ ቁጥር', value: employee.employeeId || '—' },
        {
          label: 'Current Unit / ክፍል',
          value: [employee.department, employee.team].filter(Boolean).join(' / ') || '—',
        },
        {
          label: 'Active Cycle / ዑደት',
          value: latestCycle
            ? `${latestCycle.cycle?.code || ''} — ${latestCycle.cycle?.name || ''}`
            : 'No v2 cycle assignments',
        },
        {
          label: 'Publication State',
          value: latestCycle ? `${latestCycle.overallStatus} (${latestCycle.publicationState})` : '—',
        },
      ],
      summaryMetrics: [
        { label: 'v2 Cycles Assigned', value: String(cycles.length) },
        {
          label: 'Latest Composite Score',
          value:
            latestCycle?.compositeScore !== null && latestCycle?.compositeScore !== undefined
              ? `${latestCycle.compositeScore}%`
              : 'Unreleased / Pending',
        },
        {
          label: 'Performance Band (DEC-07)',
          value: latestCycle?.performanceBand || 'Unconfigured',
        },
        { label: 'Legacy v1 Archive', value: `${legacyV1Archive.count} record(s)` },
      ],
      tables: [
        {
          sectionTitle: 'v2 Evaluation Components (Latest Cycle) / የግምገማ ክፍሎች',
          columns: [
            { header: 'Component / ክፍል', key: 'component', width: 210 },
            { header: 'Status / ሁኔታ', key: 'status', width: 110 },
            { header: 'Weight', key: 'weight', width: 90, align: 'right' },
            { header: 'Score', key: 'score', width: 101, align: 'right' },
          ],
          rows: componentRows,
          emptyText: 'No released v2 component evaluations are available for display.',
        },
        {
          sectionTitle: 'Cross-Cycle Finalized History / የቀድሞ ዑደቶች ውጤት',
          columns: [
            { header: 'Cycle', key: 'cycleCode', width: 100 },
            { header: 'Template / Scale', accessor: (r) => `${r.templateKey || '—'} (${r.scaleRange || '—'})`, width: 165 },
            { header: 'Mode', key: 'normalizationMode', width: 106 },
            { header: 'Composite', accessor: (r) => `${r.compositeScore}%`, width: 70, align: 'right' },
            { header: 'Band', accessor: (r) => r.performanceBand || 'Unconfigured', width: 70 },
          ],
          rows: crossCycleTrends,
          emptyText: 'No finalized cross-cycle totals recorded yet.',
        },
      ],
      notes: [
        'Anonymous peer reviewer identities, peer timestamps, and private evidence attachments are omitted per DEC-03 & THREAT-08.',
        'Performance bands remain null/unconfigured until ASTU HR confirms REQ-04 grading bands (DEC-07).',
        legacyV1Archive.note,
      ],
      correlationId,
    });

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="astu-transcript-${employee.employeeId || employee._id}.pdf"`,
        'Content-Length': String(pdfBuffer.length),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store, private',
      },
    });
  }

  // Organizational / Cycle Summary Export
  const res = await getOrgAnalyticsSummary({
    actor: auth.user,
    cycleId,
    departmentId,
    teamId,
    page: 1,
    limit: 100,
  });
  if (!res.ok) return res.response;

  const { completionSummary, unitSummaries, allRowsForExport, policyDisclosures } = res.data;

  await recordAudit({
    actor: auth.user,
    action: 'EVALUATION_REPORT_EXPORTED',
    targetEntity: departmentId ? 'Department' : teamId ? 'Team' : 'EvaluationCycle',
    targetId: departmentId || teamId || cycleId || auth.user._id,
    summary: `Exported organizational evaluation ${format.toUpperCase()} report (${allRowsForExport.length} rows)`,
    changes: {
      after: {
        format,
        scope: 'summary',
        cycleId: cycleId || null,
        departmentId: departmentId || null,
        teamId: teamId || null,
        rowCount: allRowsForExport.length,
      },
    },
    correlationId,
  });

  if (format === 'csv') {
    const stream = createCsvReadableStream({
      columns: EXPORT_CSV_COLUMNS,
      rowChunksAsyncIterable: (async function* () {
        const chunkSize = 200;
        for (let i = 0; i < allRowsForExport.length; i += chunkSize) {
          yield allRowsForExport.slice(i, i + chunkSize);
        }
      })(),
      includeBom: true,
    });

    return new NextResponse(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="astu-evaluation-summary.csv"',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store, private',
      },
    });
  }

  const pdfBuffer = await renderEvaluationPdfBuffer({
    title: 'ASTU Evaluation Summary Report / የአፈጻጸም ግምገማ ማጠቃለያ ሪፖርት',
    subtitle: 'Organizational Snapshot Analytics & Assignment Workflow Status',
    metadataPairs: [
      { label: 'Scope Role', value: auth.user.role },
      { label: 'Cycle Filter', value: cycleId || 'All Authorized Cycles' },
      { label: 'Total Assignments', value: String(completionSummary.total) },
      { label: 'Finalized / Acknowledged', value: `${completionSummary.finalized} finalized / ${completionSummary.acknowledgedCount} acknowledged` },
    ],
    summaryMetrics: [
      { label: 'Total Scope', value: String(completionSummary.total) },
      { label: 'In Progress / Ready', value: String(completionSummary.in_progress + completionSummary.ready_for_review) },
      { label: 'Under Review / Approved', value: String(completionSummary.under_review + completionSummary.approved) },
      { label: 'Finalized & Released', value: String(completionSummary.finalized + completionSummary.appeal_resolved) },
    ],
    tables: [
      {
        sectionTitle: 'Organizational Unit Breakdown (Frozen Launch Snapshot)',
        columns: [
          { header: 'Unit / ክፍል', key: 'departmentName', width: 175 },
          { header: 'Total', accessor: (u) => String(u.completion.total), width: 65, align: 'right' },
          { header: 'Finalized', accessor: (u) => String(u.finalizedCount), width: 70, align: 'right' },
          {
            header: 'Avg Score',
            accessor: (u) =>
              u.avgCompositeScore !== null
                ? `${u.avgCompositeScore}%`
                : u.statisticalStatus === 'suppressed_below_threshold'
                ? 'Suppressed'
                : 'Unconfigured',
            width: 95,
            align: 'right',
          },
          { header: 'Status', key: 'statisticalStatus', width: 106 },
        ],
        rows: unitSummaries,
        emptyText: 'No organizational unit assignments matched your authorized scope.',
      },
      {
        sectionTitle: 'Assignment Transcripts (Up to 100 rows in PDF; use CSV for bulk)',
        columns: [
          { header: 'Employee / ሰራተኛ', key: 'employeeName', width: 145 },
          { header: 'Unit / ክፍል', accessor: (r) => r.departmentName || '—', width: 120 },
          { header: 'Status', key: 'overallStatus', width: 95 },
          {
            header: 'Score',
            accessor: (r) =>
              r.compositeScore !== null && r.compositeScore !== undefined ? `${r.compositeScore}%` : '—',
            width: 70,
            align: 'right',
          },
          { header: 'Band', accessor: (r) => r.performanceBand || '—', width: 81 },
        ],
        rows: allRowsForExport.slice(0, 100),
        emptyText: 'No assignment records found.',
      },
    ],
    notes: [
      policyDisclosures.statisticalNote,
      policyDisclosures.bandsNote,
      ...(allRowsForExport.length > 100
        ? [`Showing first 100 of ${allRowsForExport.length} records in PDF summary; download CSV export for the complete dataset.`]
        : []),
    ],
    correlationId,
  });

  return new NextResponse(pdfBuffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="astu-evaluation-summary.pdf"',
      'Content-Length': String(pdfBuffer.length),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store, private',
    },
  });
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    return await handleExport(request, {
      format: searchParams.get('format') || 'pdf',
      scope: searchParams.get('scope') || 'summary',
      userId: searchParams.get('userId'),
      cycleId: searchParams.get('cycleId'),
      departmentId: searchParams.get('departmentId'),
      teamId: searchParams.get('teamId'),
      lang: searchParams.get('lang') || 'bilingual',
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request) {
  try {
    let body = {};
    try {
      body = await request.json();
    } catch {
      return apiError(400, 'Invalid JSON request body');
    }
    return await handleExport(request, body);
  } catch (error) {
    return handleApiError(error);
  }
}
