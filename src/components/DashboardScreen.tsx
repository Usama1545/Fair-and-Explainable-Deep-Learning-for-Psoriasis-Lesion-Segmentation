import React, { useMemo, useState } from 'react';
import {
  AnalysisResults,
  DatasetRow,
  DatasetSummary,
  FITZPATRICK_TONES,
  FitzpatrickTone,
  GroupSummaryStats,
  LoadedMask,
  MIN_VALID_GROUP_N,
  TONE_ROMAN,
} from '../types/fairness';
import {
  AnnotatorAgreementChart,
  SubgroupBoxPlotChart,
  ToneDistributionBarChart,
} from './Charts';
import { buildPerImageCsv, buildSummaryJson, triggerTextDownload } from '../lib/exports';
import { Download } from 'lucide-react';

interface DashboardScreenProps {
  datasetSummary: DatasetSummary | null;
  psoriasisRows: DatasetRow[];
  masks: Map<string, LoadedMask>;
  analysis: AnalysisResults | null;
}

export const LIMITATIONS_LIST = [
  'The Fitzpatrick Type VI group is small; any subgroup with held-out test sample size n < 30 is flagged as not valid for statistical comparison.',
  'The two skin-tone annotators (fitzpatrick_scale vs fitzpatrick_centaur) frequently disagree; their labels are tracked via an agreement matrix and are never averaged.',
  'The base fitzpatrick17k.csv contains no patient_id column, so patient-level split leakage cannot be ruled out unless supplied in an uploaded metadata file.',
  'The CSV contains no ground-truth masks; uploaded masks may be hand-annotated only for a small subset (or synthetically generated if Illustrative Simulation mode is explicitly enabled).',
  'Pixel overlap metrics (Dice and IoU) evaluate geometric boundary agreement only and do not measure clinical usefulness or dermatological accuracy.',
  'Fairness conclusions apply strictly to the specific images, masks, probability maps, and Fitzpatrick groups tested in this session.',
];

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  datasetSummary,
  psoriasisRows,
  masks,
  analysis,
}) => {
  const [toneFilter, setToneFilter] = useState<'all' | FitzpatrickTone>('all');
  const [qcFilter, setQcFilter] = useState<string>('all');
  const [splitFilter, setSplitFilter] = useState<'test' | 'tuning' | 'all'>('test');

  const qcOptions = useMemo(() => {
    const set = new Set<string>();
    psoriasisRows.forEach((r) => {
      if (r.qc) set.add(r.qc);
    });
    return Array.from(set).sort();
  }, [psoriasisRows]);

  const filteredGroupStats: GroupSummaryStats[] = useMemo(() => {
    if (!analysis) return [];
    const targetCases = analysis.allCases.filter((c) => {
      if (splitFilter !== 'all' && c.split !== splitFilter) return false;
      if (toneFilter !== 'all' && c.tone !== toneFilter) return false;
      if (qcFilter !== 'all' && c.qc !== qcFilter) return false;
      return true;
    });

    return FITZPATRICK_TONES.filter((t) =>
      toneFilter === 'all' ? true : t === toneFilter
    ).map((tone) => {
      const baseStat = analysis.groupStats.find((g) => g.tone === tone)!;
      const cases = targetCases.filter((c) => c.tone === tone);
      const gDiceVals = cases
        .map((c) => c.globalMetrics.dice)
        .filter((v): v is number => v !== null);
      const gIouVals = cases
        .map((c) => c.globalMetrics.iou)
        .filter((v): v is number => v !== null);
      const pDiceVals = cases
        .map((c) => c.perToneMetrics.dice)
        .filter((v): v is number => v !== null);
      const pIouVals = cases
        .map((c) => c.perToneMetrics.iou)
        .filter((v): v is number => v !== null);

      return {
        ...baseStat,
        n: gDiceVals.length,
        validForComparison: gDiceVals.length >= MIN_VALID_GROUP_N,
        globalDiceValues: gDiceVals,
        globalIouValues: gIouVals,
        perToneDiceValues: pDiceVals,
        perToneIouValues: pIouVals,
      };
    });
  }, [analysis, splitFilter, toneFilter, qcFilter]);

  const imagesLoaded = psoriasisRows.filter((r) => r.imageStatus === 'loaded').length;
  const imagesFailed = psoriasisRows.filter((r) => r.imageStatus === 'failed').length;
  const masksUploaded = masks.size;
  const masksPending = Math.max(0, (datasetSummary?.psoriasisRows ?? 0) - masksUploaded);

  return (
    <div className="space-y-6">
      {/* Header + Downloads */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Research Fairness Dashboard
            {analysis?.isSimulated ? ' · SIMULATED METRICS' : ''}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            All counts and visualizations reflect loaded CSV records and uploaded mask/probability map pairs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!analysis}
            onClick={() => {
              if (!analysis) return;
              triggerTextDownload(
                buildPerImageCsv(analysis),
                'fitzpatrick_per_image_metrics.csv',
                'text/csv'
              );
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Per-Image CSV
          </button>

          <button
            type="button"
            disabled={!analysis}
            onClick={() => {
              if (!analysis) return;
              triggerTextDownload(
                buildSummaryJson(datasetSummary, analysis, psoriasisRows),
                'fitzpatrick_fairness_summary.json',
                'application/json'
              );
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Summary JSON
          </button>
        </div>
      </div>

      {/* Dataset & Asset Counts Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        {[
          { label: 'Total CSV Rows', val: datasetSummary?.totalRows ?? 0 },
          { label: 'Psoriasis Rows', val: datasetSummary?.psoriasisRows ?? 0 },
          { label: 'Excluded Pustular', val: datasetSummary?.excludedPustularRows ?? 0 },
          { label: 'Unlabelled (-1)', val: datasetSummary?.unlabelledPsoriasisRows ?? 0 },
          { label: 'Images Loaded', val: imagesLoaded },
          { label: 'Images Failed', val: imagesFailed },
          { label: 'Masks Uploaded', val: masksUploaded },
          { label: 'Masks Pending', val: masksPending },
        ].map((item) => (
          <div
            key={item.label}
            className="bg-white border border-slate-200 rounded-lg p-3.5"
          >
            <div className="text-[11px] text-slate-500 truncate">{item.label}</div>
            <div className="text-xl font-mono font-semibold text-slate-900 mt-1 tabular-nums">
              {item.val.toLocaleString()}
            </div>
          </div>
        ))}
      </div>

      {/* Dataset Tone & Agreement Charts */}
      {datasetSummary ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ToneDistributionBarChart summary={datasetSummary} />
          <AnnotatorAgreementChart summary={datasetSummary} />
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg p-6 text-xs text-slate-600">
          Load <span className="font-mono">fitzpatrick17k.csv</span> on the Inputs screen to render tone distribution and annotator agreement charts.
        </div>
      )}

      {/* Interactive Filters + Box Plots */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="text-xs font-medium text-slate-700">
          Evaluation Box Plot Filters
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={String(toneFilter)}
            onChange={(e) =>
              setToneFilter(
                e.target.value === 'all' ? 'all' : (Number(e.target.value) as FitzpatrickTone)
              )
            }
            className="text-xs border border-slate-200 rounded-md px-2.5 py-1.5 bg-slate-50 text-slate-800"
          >
            <option value="all">All Tone Groups (I–VI)</option>
            {FITZPATRICK_TONES.map((t) => (
              <option key={t} value={t}>
                Type {TONE_ROMAN[t]}
              </option>
            ))}
          </select>

          <select
            value={qcFilter}
            onChange={(e) => setQcFilter(e.target.value)}
            className="text-xs border border-slate-200 rounded-md px-2.5 py-1.5 bg-slate-50 text-slate-800"
          >
            <option value="all">All Quality Bands (qc)</option>
            {qcOptions.map((q) => (
              <option key={q} value={q}>
                {q}
              </option>
            ))}
          </select>

          <select
            value={splitFilter}
            onChange={(e) => setSplitFilter(e.target.value as 'test' | 'tuning' | 'all')}
            className="text-xs border border-slate-200 rounded-md px-2.5 py-1.5 bg-slate-50 text-slate-800"
          >
            <option value="test">Held-Out Test Split</option>
            <option value="tuning">Tuning Split</option>
            <option value="all">All Splits</option>
          </select>
        </div>
      </div>

      {analysis ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SubgroupBoxPlotChart
            groupStats={filteredGroupStats}
            metric="dice"
            isSimulated={analysis.isSimulated}
          />
          <SubgroupBoxPlotChart
            groupStats={filteredGroupStats}
            metric="iou"
            isSimulated={analysis.isSimulated}
          />
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg p-6 text-center text-xs text-slate-600">
          Masks pending — Dice and IoU subgroup box plots will appear after masks and probability maps are paired (or Illustrative Simulation is enabled).
        </div>
      )}

      {/* Limitations Panel */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">
          Methodological Limitations & Scope Guardrails
        </h3>
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs text-slate-700 list-disc pl-5">
          {LIMITATIONS_LIST.map((item) => (
            <li key={item} className="leading-relaxed">
              {item}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
