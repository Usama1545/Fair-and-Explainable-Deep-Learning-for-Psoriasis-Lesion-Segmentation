import React, { useEffect, useState } from 'react';
import {
  AnalysisResults,
  DatasetRow,
  DatasetSummary,
  HumanReviewDecision,
  TestRecord,
} from '../types/fairness';
import { runAllLiveTests } from '../lib/testSuite';
import { buildMarkdownReport, triggerTextDownload } from '../lib/exports';
import { LIMITATIONS_LIST } from './DashboardScreen';
import { CheckCircle2, FileText, Play, XCircle } from 'lucide-react';

interface TestsAndAboutScreenProps {
  mode: 'tests' | 'about';
  datasetSummary: DatasetSummary | null;
  psoriasisRows: DatasetRow[];
  analysis: AnalysisResults | null;
  masksCount: number;
  probMapsCount: number;
  decisions: Map<string, HumanReviewDecision>;
}

export const TestsAndAboutScreen: React.FC<TestsAndAboutScreenProps> = ({
  mode,
  datasetSummary,
  psoriasisRows,
  analysis,
  masksCount,
  probMapsCount,
  decisions,
}) => {
  const [tests, setTests] = useState<TestRecord[]>([]);
  const [lastRunAt, setLastRunAt] = useState<string | null>(null);

  const executeTests = () => {
    const res = runAllLiveTests();
    setTests(res);
    setLastRunAt(new Date().toISOString());
  };

  useEffect(() => {
    if (mode === 'tests' && tests.length === 0) {
      executeTests();
    }
  }, [mode, tests.length]);

  const markdownPreview = buildMarkdownReport({
    datasetSummary,
    psoriasisRows,
    analysis,
    masksCount,
    probMapsCount,
    decisions,
  });

  if (mode === 'tests') {
    const passCount = tests.filter((t) => t.passed).length;
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Live Verification Test Suite ({passCount}/{tests.length} Passed)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Executes directly against the segmentation metric engine, CSV cohort parser, empty-mask logic, and dimension-mismatch validator.
              {lastRunAt ? ` Last run: ${lastRunAt.slice(0, 19)}Z` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={executeTests}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            Run all tests
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 font-medium">ID</th>
                  <th className="py-2.5 px-3 font-medium">Description</th>
                  <th className="py-2.5 px-3 font-medium">Input</th>
                  <th className="py-2.5 px-3 font-medium">Expected Output</th>
                  <th className="py-2.5 px-3 font-medium">Observed Output (Live)</th>
                  <th className="py-2.5 px-3 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tests.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50 align-top">
                    <td className="py-3 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {t.id}
                      <div className="text-[10px] font-normal text-slate-400">
                        {t.durationMs} ms
                      </div>
                    </td>
                    <td className="py-3 px-3 text-slate-800 max-w-xs">
                      <div className="font-semibold">{t.name}</div>
                      <div className="text-slate-500 mt-0.5">{t.description}</div>
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700 max-w-xs">
                      {t.inputSummary}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-700 max-w-xs">
                      {t.expectedOutput}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-900 max-w-xs">
                      {t.observedOutput}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      {t.passed ? (
                        <span className="inline-flex items-center gap-1 font-mono font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" /> PASS
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-mono font-semibold text-rose-700">
                          <XCircle className="w-3.5 h-3.5" /> FAIL
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Project Header & Non-Diagnostic Notice */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
        <div className="text-xs font-mono text-slate-500">
          Intro to AI Course Project · Usama Yasin (MSCS, Fa26-mscs-006)
        </div>
        <h2 className="text-xl font-semibold text-slate-900">
          Fair and Explainable Deep Learning for Psoriasis Lesion Segmentation Across Diverse Skin Tones
        </h2>
        <p className="text-sm text-slate-700 leading-relaxed max-w-4xl">
          Reference paper: <strong>&ldquo;Fitzpatrick Thresholding for Skin Image Segmentation&rdquo;</strong> (Stothers, Xu, Reeves, Gracey; arXiv:2510.06655; MICCAI 2025 ISIC Workshop — verify exact title with course instructor). This application is strictly an academic fairness-auditing prototype and is <strong>not a diagnostic tool</strong>; it never outputs a medical diagnosis, disease severity score, or treatment recommendation.
        </p>
      </div>

      {/* Research Mapping */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900">
          Research Mapping: Paper Method vs Prototype Scope
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs leading-relaxed">
          <div className="bg-slate-50 border border-slate-200 rounded-md p-4 space-y-1.5">
            <div className="font-semibold text-slate-900">Problem</div>
            <p className="text-slate-700">
              Segmentation performance on psoriasis images degrades on darker skin tones (Fitzpatrick V–VI), and relying on a single global binarization threshold can conceal subgroup disparities.
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-md p-4 space-y-1.5">
            <div className="font-semibold text-slate-900">Method</div>
            <p className="text-slate-700">
              Select a separate decision threshold per Fitzpatrick skin-tone group, calibrated on a tuning split and evaluated on a held-out test split, and compare against a single global threshold baseline.
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-md p-4 space-y-1.5">
            <div className="font-semibold text-slate-900">Prototype Function (Reproduced)</div>
            <p className="text-slate-700">
              Implements the threshold sweep (0.05 to 0.95), per-group Dice and IoU statistics, subgroup gap calculation, empty-mask auditing, and interactive FP/FN failure-region viewer.
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-md p-4 space-y-1.5">
            <div className="font-semibold text-slate-900">Not Reproduced</div>
            <p className="text-slate-700">
              Does not train segmentation neural networks (U-Net, ResU-Net, SETR-small), perform clinical validation, or make any diagnostic claim. Model probability maps are imported as documented predictions.
            </p>
          </div>

          <div className="md:col-span-2 bg-slate-50 border border-slate-200 rounded-md p-4 space-y-1.5">
            <div className="font-semibold text-slate-900">Explainability Extension</div>
            <p className="text-slate-700">
              The Gemini-powered AI Review Assistant provides structured natural-language boundary explanations derived strictly from computed overlap metrics and bounding-box region summaries. The original paper itself does not cover explainability.
            </p>
          </div>
        </div>
      </div>

      {/* Limitations & Data Governance */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Dataset Rules & Study Limitations
        </h3>
        <ul className="space-y-2 text-xs text-slate-700 list-disc pl-5">
          <li>
            Use only public, consented, or anonymized images; verify source licenses prior to publishing results. Never use <span className="font-mono">student_drift_dataset_6000.csv</span> as lesion ground truth.
          </li>
          {LIMITATIONS_LIST.map((lim) => (
            <li key={lim}>{lim}</li>
          ))}
        </ul>
      </div>

      {/* Report Export Preview */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Markdown Research Report Export
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Includes problem statement, workflow, dataset summary, threshold results, evaluation, and limitations.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              triggerTextDownload(
                markdownPreview,
                'fitzpatrick_fairness_report.md',
                'text/markdown'
              )
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            Download Markdown Report
          </button>
        </div>

        <pre className="bg-slate-50 border border-slate-200 rounded-md p-4 text-xs font-mono text-slate-800 overflow-x-auto max-h-80 whitespace-pre-wrap">
          {markdownPreview}
        </pre>
      </div>
    </div>
  );
};
