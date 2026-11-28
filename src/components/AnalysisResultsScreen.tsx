import React, { useMemo, useState } from 'react';
import {
  AnalysisResults,
  FITZPATRICK_TONES,
  MIN_VALID_GROUP_N,
  TONE_ROMAN,
} from '../types/fairness';
import { ThresholdSweepChart } from './Charts';
import { AlertTriangle, Eye } from 'lucide-react';

interface AnalysisResultsScreenProps {
  analysis: AnalysisResults | null;
  onInspectCase: (md5hash: string) => void;
}

export const AnalysisResultsScreen: React.FC<AnalysisResultsScreenProps> = ({
  analysis,
  onInspectCase,
}) => {
  const [toneFilter, setToneFilter] = useState<'all' | number>('all');
  const [splitFilter, setSplitFilter] = useState<'test' | 'tuning' | 'all'>('test');

  const filteredCases = useMemo(() => {
    if (!analysis) return [];
    const base =
      splitFilter === 'test'
        ? analysis.testCases
        : splitFilter === 'tuning'
        ? analysis.allCases.filter((c) => c.split === 'tuning')
        : analysis.allCases;

    return base.filter((c) =>
      toneFilter === 'all' ? true : c.tone === toneFilter
    );
  }, [analysis, splitFilter, toneFilter]);

  if (!analysis) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
        <h3 className="text-base font-semibold text-slate-900">
          Masks Pending — Threshold Analysis Ready When Paired
        </h3>
        <p className="text-sm text-slate-600 max-w-xl mx-auto mt-1.5">
          Upload matching ground-truth PNG masks and model probability maps (PNG or .npy) for labelled psoriasis cases on the Inputs screen, or enable Illustrative Simulation mode to run the threshold sweep.
        </p>
      </div>
    );
  }

  const fmt = (v: number | null, d = 4) => (v !== null ? v.toFixed(d) : '—');

  return (
    <div className="space-y-6">
      {/* Reproducibility & Subgroup Gap Header Strip */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Threshold Sweep & Held-Out Fairness Evaluation
              {analysis.isSimulated ? ' · SIMULATED' : ''}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Thresholds swept from 0.05 to 0.95 (step 0.05) on Tuning split (n={analysis.tuningCount}) and evaluated on Held-Out Test split (n={analysis.testCount}). Reproducible seed: <span className="font-mono font-semibold text-slate-800">{analysis.seed}</span>.
            </p>
          </div>
          {analysis.isSimulated && (
            <span className="text-xs font-mono font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-md">
              SIMULATED DATA — NOT REAL PATIENT MASKS
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5">
            <div className="text-xs text-slate-500">Global Baseline Threshold</div>
            <div className="text-2xl font-mono font-semibold text-slate-900 mt-1 tabular-nums">
              {analysis.globalThreshold.toFixed(2)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Selected on tuning split
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5">
            <div className="text-xs text-slate-500">Subgroup Gap (Global)</div>
            <div className="text-2xl font-mono font-semibold text-slate-900 mt-1 tabular-nums">
              {fmt(analysis.subgroupGapGlobal)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Best minus worst group mean
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5">
            <div className="text-xs text-slate-500">Subgroup Gap (Per-Tone)</div>
            <div className="text-2xl font-mono font-semibold text-blue-700 mt-1 tabular-nums">
              {fmt(analysis.subgroupGapPerTone)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Valid groups (n&ge;{MIN_VALID_GROUP_N}): {fmt(analysis.validSubgroupGapPerTone)}
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5">
            <div className="text-xs text-slate-500">Empty Mask Audit</div>
            <div className="text-2xl font-mono font-semibold text-slate-900 mt-1 tabular-nums">
              {analysis.bothEmptyExcludedTotal} / {analysis.singleEmptyZeroTotal}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Excluded (both empty) / Zero-Dice (1 empty)
            </div>
          </div>
        </div>
      </div>

      {/* Sweep Chart */}
      <ThresholdSweepChart analysis={analysis} />

      {/* Sample Size Rule Callout */}
      <div className="bg-slate-100 border border-slate-200 rounded-lg px-4 py-3 flex items-center gap-3 text-xs text-slate-700">
        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
        <span>
          <strong>Statistical Validity Rule:</strong> Fitzpatrick groups with held-out test sample count <span className="font-mono">n &lt; {MIN_VALID_GROUP_N}</span> are displayed for transparency but explicitly labelled <strong>&quot;not valid for comparison&quot;</strong>.
        </span>
      </div>

      {/* Per-Group Side-by-Side Comparison Table (Baseline vs Per-Tone) */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Per-Group Held-Out Test Results: Global Baseline vs Per-Tone Thresholds
              {analysis.isSimulated ? ' · SIMULATED' : ''}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Mean, Median, SD, and sample size (n) on held-out test cases. Cases where both masks are empty are excluded from averages.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-md">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-3 font-medium">Tone Group</th>
                <th className="py-2.5 px-3 font-medium text-right">n (Test)</th>
                <th className="py-2.5 px-3 font-medium text-right">Global t*</th>
                <th className="py-2.5 px-3 font-medium text-right">Global Dice (Mean ± SD)</th>
                <th className="py-2.5 px-3 font-medium text-right">Global Median</th>
                <th className="py-2.5 px-3 font-medium text-right">Global IoU</th>
                <th className="py-2.5 px-3 font-medium text-right">Per-Tone t*</th>
                <th className="py-2.5 px-3 font-medium text-right">Per-Tone Dice (Mean ± SD)</th>
                <th className="py-2.5 px-3 font-medium text-right">Per-Tone Median</th>
                <th className="py-2.5 px-3 font-medium text-right">Per-Tone IoU</th>
                <th className="py-2.5 px-3 font-medium text-right">Dice Diff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
              {analysis.groupStats.map((g) => (
                <tr key={g.tone} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-sans font-medium text-slate-900">
                    Type {g.roman}
                    {!g.validForComparison && (
                      <span className="ml-2 text-[11px] font-mono text-amber-700">
                        not valid for comparison (n&lt;{MIN_VALID_GROUP_N})
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-800">
                    {g.n}
                    {g.excludedEmptyCount > 0 && (
                      <span className="text-slate-400 ml-1">(-{g.excludedEmptyCount} empty)</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600">
                    {analysis.globalThreshold.toFixed(2)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-800">
                    {g.globalDiceMean !== null
                      ? `${g.globalDiceMean.toFixed(4)} ± ${(g.globalDiceSd ?? 0).toFixed(4)}`
                      : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600">
                    {fmt(g.globalDiceMedian)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600">
                    {fmt(g.globalIouMean)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-semibold text-blue-700">
                    {g.perToneThreshold !== null ? g.perToneThreshold.toFixed(2) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-900 font-semibold">
                    {g.perToneDiceMean !== null
                      ? `${g.perToneDiceMean.toFixed(4)} ± ${(g.perToneDiceSd ?? 0).toFixed(4)}`
                      : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-700">
                    {fmt(g.perToneDiceMedian)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-700">
                    {fmt(g.perToneIouMean)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-semibold ${
                      g.diceDelta === null
                        ? 'text-slate-400'
                        : g.diceDelta > 0.0001
                        ? 'text-emerald-700'
                        : g.diceDelta < -0.0001
                        ? 'text-rose-700'
                        : 'text-slate-500'
                    }`}
                  >
                    {g.diceDelta !== null
                      ? `${g.diceDelta >= 0 ? '+' : ''}${g.diceDelta.toFixed(4)}`
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Per-Image Table */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Per-Image Evaluation Table ({filteredCases.length} cases)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Inspect individual masks, FP/FN areas, and boundary overlays.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={splitFilter}
              onChange={(e) => setSplitFilter(e.target.value as 'test' | 'tuning' | 'all')}
              className="text-xs border border-slate-200 rounded-md px-2.5 py-1.5 bg-white text-slate-700"
            >
              <option value="test">Held-Out Test Split</option>
              <option value="tuning">Tuning Split</option>
              <option value="all">All Evaluable Splits</option>
            </select>

            <select
              value={String(toneFilter)}
              onChange={(e) =>
                setToneFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              className="text-xs border border-slate-200 rounded-md px-2.5 py-1.5 bg-white text-slate-700"
            >
              <option value="all">All Tones (I–VI)</option>
              {FITZPATRICK_TONES.map((t) => (
                <option key={t} value={t}>
                  Type {TONE_ROMAN[t]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-md max-h-[420px]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2 px-3 font-medium">md5hash</th>
                <th className="py-2 px-3 font-medium">Tone</th>
                <th className="py-2 px-3 font-medium">Split</th>
                <th className="py-2 px-3 font-medium text-right">Global Dice / IoU</th>
                <th className="py-2 px-3 font-medium text-right">Per-Tone t*</th>
                <th className="py-2 px-3 font-medium text-right">Per-Tone Dice / IoU</th>
                <th className="py-2 px-3 font-medium">Flags</th>
                <th className="py-2 px-3 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
              {filteredCases.map((c) => {
                const isLow =
                  c.perToneMetrics.dice !== null && c.perToneMetrics.dice < 0.6;
                return (
                  <tr key={c.md5hash} className="hover:bg-slate-50">
                    <td className="py-2 px-3 text-slate-900">{c.md5hash}</td>
                    <td className="py-2 px-3 font-sans text-slate-700">
                      Type {TONE_ROMAN[c.tone]}
                    </td>
                    <td className="py-2 px-3 text-slate-600">{c.split}</td>
                    <td className="py-2 px-3 text-right text-slate-700">
                      {c.globalMetrics.dice !== null
                        ? `${c.globalMetrics.dice.toFixed(3)} / ${c.globalMetrics.iou?.toFixed(3)}`
                        : 'Undef. (empty)'}
                    </td>
                    <td className="py-2 px-3 text-right text-blue-700">
                      {c.perToneMetrics.thresholdUsed.toFixed(2)}
                    </td>
                    <td className="py-2 px-3 text-right font-semibold text-slate-900">
                      {c.perToneMetrics.dice !== null
                        ? `${c.perToneMetrics.dice.toFixed(3)} / ${c.perToneMetrics.iou?.toFixed(3)}`
                        : 'Undef. (empty)'}
                    </td>
                    <td className="py-2 px-3 font-sans text-slate-600">
                      {c.perToneMetrics.emptyStatus === 'both_empty_excluded'
                        ? 'Both empty (excluded)'
                        : c.perToneMetrics.emptyStatus === 'single_empty_zero'
                        ? 'Single empty (Dice=0)'
                        : isLow
                        ? 'Low Dice (<0.60)'
                        : c.isSimulated
                        ? 'SIMULATED'
                        : 'OK'}
                    </td>
                    <td className="py-2 px-3 text-right font-sans">
                      <button
                        type="button"
                        onClick={() => onInspectCase(c.md5hash)}
                        className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 font-medium whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" /> Inspect
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
