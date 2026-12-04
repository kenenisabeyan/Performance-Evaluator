import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Evaluation from '@/models/Evaluation';
import { handleApiError, requireAuth } from '@/lib/authz';

export async function GET() {
  try {
    const auth = await requireAuth();
    if (!auth.ok) return auth.response;

    await connectDB();

    // Legacy self-service summary: restrict strictly to approved schemaVersion != 2 records
    // so evaluatees never view unreleased (draft/submitted/reviewed) evaluations or Phase 04 v2 records
    const evaluations = await Evaluation.find({
      evaluatee: auth.user._id,
      schemaVersion: { $ne: 2 },
      status: 'approved',
      isActive: true,
    })
      .populate('evaluator', 'firstName lastName')
      .populate('evaluatee', 'firstName lastName')
      .sort({ createdAt: -1 });

    if (evaluations.length === 0) {
      return NextResponse.json({
        success: true,
        message: 'No evaluation results found',
        evaluation: null,
      });
    }

    const latestEvaluation = evaluations[0];

    const selfEvaluation = evaluations.find((e) => e.evaluationType === 'self');
    const peerEvaluations = evaluations.filter((e) => e.evaluationType === 'peer');
    const supervisorEvaluations = evaluations.filter((e) => e.evaluationType === 'supervisor');

    const selfScore = selfEvaluation?.overallScore || 0;
    const peerScore =
      peerEvaluations.length > 0
        ? peerEvaluations.reduce((sum, e) => sum + (e.overallScore || 0), 0) / peerEvaluations.length
        : 0;
    const supervisorScore =
      supervisorEvaluations.length > 0
        ? supervisorEvaluations.reduce((sum, e) => sum + (e.overallScore || 0), 0) /
          supervisorEvaluations.length
        : 0;

    // Preserving existing calculation formula pending ASTU HR confirmation
    const totalScore = Math.round(supervisorScore * 0.7 + peerScore * 0.15 + selfScore * 0.15);

    const result = {
      name: `${auth.user.firstName || 'Employee'} ${auth.user.lastName || ''}`.trim(),
      work: selfEvaluation?.criteria?.[0]?.criterion || 'General Performance',
      job: auth.user.position || 'Employee',
      year: new Date().getFullYear(),
      leader: supervisorEvaluations[0]?.evaluator?.firstName
        ? `${supervisorEvaluations[0].evaluator.firstName} ${supervisorEvaluations[0].evaluator.lastName}`
        : 'Team Leader',
      leaderSign: latestEvaluation.status === 'approved' ? 'Approved' : latestEvaluation.status,
      leaderDate:
        latestEvaluation?.createdAt?.toLocaleDateString() || new Date().toLocaleDateString(),
      leaderMark: supervisorScore,
      selfMark: selfScore,
      peerMark: peerScore,
      otherMark: 0,
      summary: `Overall performance evaluation for ${new Date().getFullYear()}. Total score: ${totalScore}%`,
      approver: latestEvaluation.status === 'approved' ? 'Approved' : 'Pending Approval',
      approverSign: latestEvaluation.status === 'approved' ? 'Approved' : '-',
      approverDate:
        latestEvaluation?.reviewDate?.toLocaleDateString() ||
        latestEvaluation?.updatedAt?.toLocaleDateString() ||
        '-',
      totalScore,
    };

    return NextResponse.json({ success: true, evaluation: result });
  } catch (error) {
    return handleApiError(error);
  }
}
