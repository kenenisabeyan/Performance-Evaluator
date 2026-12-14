import EvaluationsShell from '@/components/evaluations/EvaluationsShell';

export const metadata = {
  title: 'Evaluation Management | ASTU-EPMS',
};

export default function EvaluationsRootLayout({ children }) {
  return <EvaluationsShell>{children}</EvaluationsShell>;
}
