import React, { useState } from 'react';
import {
  AnalysisResults,
  DatasetSummary,
  FITZPATRICK_TONES,
  FitzpatrickTone,
  GroupSummaryStats,
  MIN_VALID_GROUP_N,
  TONE_ROMAN,
  TONE_SWATCH,
} from '../types/fairness';

const TONE_LINE_COLOR: Record<FitzpatrickTone, string> = {
  1: '#0284C7',
  2: '#2563EB',
  3: '#0D9488',
  4: '#D97706',
  5: '#DC2626',
  6: '#7C3AED',
};

export const ToneDistributionBarChart: React.FC<{
  summary: DatasetSummary;
}> = ({ summary }) => {
  const counts = FITZPATRICK_TONES.map((t) => summary.toneCounts[t] ?? 0);
  const maxCount = Math.max(1, ...counts);

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5">
      <div className="flex items-baseline justify-between gap-4 mb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Psoriasis Cohort Tone Distribution (Fitzpatrick Scale I–VI)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Uses primary annotator (fitzpatrick_scale). {summary.unlabelledPsoriasisRows} unlabelled (-1) rows excluded.
          </p>
        </div>
        <span className="text-xs font-mono text-slate-500 tabular-nums shrink-0">
          n = {summary.psoriasisRows - summary.unlabelledPsoriasisRows} labelled
        </span>
      </div>

      <div className="w-full overflow-x-auto">
        <svg viewBox="0 0 560 220" className="w-full h-52 min-w-[420px]" role="img" aria-label="Fitzpatrick tone distribution bar chart">
          {/* Grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = 175 - frac * 135;
            return (
              <g key={frac}>
                <line x1={48} y1={y} x2={540} y2={y} stroke="#E2E8F0" strokeWidth={1} />
                <text
                  x={42}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {Math.round(maxCount * frac)}
                </text>
              </g>
            );
          })}

          {FITZPATRICK_TONES.map((tone, i) => {
            const count = counts[i];
            const barH = (count / maxCount) * 135;
            const x = 68 + i * 80;
            const y = 175 - barH;
            return (
              <g key={tone}>
                <rect
                  x={x}
                  y={y}
                  width={44}
                  height={Math.max(2, barH)}
                  rx={3}
                  fill="#1E293B"
                />
                <rect
                  x={x}
                  y={y}
                  width={44}
                  height={Math.min(6, Math.max(2, barH))}
                  rx={2}
                  fill={TONE_SWATCH[tone]}
                />
                <text
                  x={x + 22}
                  y={y - 6}
                  textAnchor="middle"
                  className="fill-slate-800 text-[11px] font-mono font-semibold"
                >
                  n={count}
                </text>
                <text
                  x={x + 22}
                  y={196}
                  textAnchor="middle"
                  className="fill-slate-700 text-[11px] font-medium"
                >
                  Type {TONE_ROMAN[tone]}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

export const AnnotatorAgreementChart: React.FC<{
  summary: DatasetSummary;
}> = ({ summary }) => {
  const matrix = summary.agreementMatrix;
  let maxCell = 1;
  for (const row of matrix) {
    for (const v of row) {
      if (v > maxCell) maxCell = v;
    }
  }

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5">
      <div className="flex items-baseline justify-between gap-4 mb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Annotator Agreement Matrix (Scale vs Centaur)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Exact match rate across psoriasis rows with both labels; tones are never averaged.
          </p>
        </div>
        <span className="text-xs font-mono font-semibold text-slate-800 tabular-nums shrink-0">
          {summary.annotatorAgreementRate !== null
            ? `${(summary.annotatorAgreementRate * 100).toFixed(1)}% exact (${summary.annotatorExactMatches}/${summary.annotatorComparedCount})`
            : 'N/A'}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs font-mono tabular-nums">
          <thead>
            <tr>
              <th className="p-1.5 text-left text-slate-500 font-medium border-b border-slate-200">
                Scale \ Centaur
              </th>
              {FITZPATRICK_TONES.map((c) => (
                <th
                  key={c}
                  className="p-1.5 text-center text-slate-700 font-semibold border-b border-slate-200"
                >
                  {TONE_ROMAN[c]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {FITZPATRICK_TONES.map((rTone, rIdx) => (
              <tr key={rTone}>
                <td className="p-1.5 font-semibold text-slate-700 border-r border-slate-200">
                  Type {TONE_ROMAN[rTone]}
                </td>
                {FITZPATRICK_TONES.map((cTone, cIdx) => {
                  const val = matrix[rIdx]?.[cIdx] ?? 0;
                  const intensity = val / maxCell;
                  const isDiag = rIdx === cIdx;
                  const bg =
                    val === 0
                      ? 'bg-slate-50 text-slate-400'
                      : isDiag
                      ? 'text-white font-semibold'
                      : 'text-slate-900';
                  const style: React.CSSProperties =
                    val === 0
                      ? {}
                      : isDiag
                      ? {
                          backgroundColor: `rgba(37, 99, 235, ${0.35 + intensity * 0.65})`,
                        }
                      : {
                          backgroundColor: `rgba(245, 158, 11, ${0.15 + intensity * 0.55})`,
                        };
                  return (
                    <td
                      key={cTone}
                      style={style}
                      className={`p-2 text-center border border-slate-100 ${bg}`}
                    >
                      {val}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const ThresholdSweepChart: React.FC<{
  analysis: AnalysisResults;
}> = ({ analysis }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pts = analysis.sweepCurve;
  const W = 640;
  const H = 260;
  const padL = 48;
  const padR = 20;
  const padT = 20;
  const padB = 38;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xFor = (i: number) => padL + (i / (pts.length - 1)) * plotW;
  const yFor = (dice: number) => padT + (1 - dice) * plotH;

  const buildPath = (getter: (p: (typeof pts)[number]) => number | null) => {
    let d = '';
    pts.forEach((p, idx) => {
      const val = getter(p);
      if (val === null) return;
      const cmd = d === '' ? 'M' : 'L';
      d += `${cmd} ${xFor(idx).toFixed(1)} ${yFor(val).toFixed(1)} `;
    });
    return d;
  };

  const globalIdx = pts.findIndex(
    (p) => Math.abs(p.threshold - analysis.globalThreshold) < 0.001
  );
  const activePoint = hoverIdx !== null ? pts[hoverIdx] : null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-4 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Tuning Split Threshold Sweep (0.05 to 0.95)
            {analysis.isSimulated ? ' · SIMULATED' : ''}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Mean Dice on Tuning split (n={analysis.tuningCount}). Dashed black line = global mean; colored lines = Fitzpatrick I–VI.
          </p>
        </div>
        <span className="text-xs font-mono text-slate-700 tabular-nums">
          Global t* = {analysis.globalThreshold.toFixed(2)}
        </span>
      </div>

      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-64 min-w-[480px]">
          {[0, 0.25, 0.5, 0.75, 1].map((v) => {
            const y = yFor(v);
            return (
              <g key={v}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#E2E8F0" strokeWidth={1} />
                <text x={padL - 6} y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                  {v.toFixed(2)}
                </text>
              </g>
            );
          })}

          {pts.map((p, idx) => {
            if (idx % 2 !== 0 && idx !== pts.length - 1) return null;
            const x = xFor(idx);
            return (
              <text
                key={p.threshold}
                x={x}
                y={H - 14}
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-mono"
              >
                {p.threshold.toFixed(2)}
              </text>
            );
          })}

          {/* Global optimal marker */}
          {globalIdx >= 0 && (
            <line
              x1={xFor(globalIdx)}
              y1={padT}
              x2={xFor(globalIdx)}
              y2={H - padB}
              stroke="#0F172A"
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />
          )}

          {/* Per-tone curves */}
          {FITZPATRICK_TONES.map((tone) => {
            const path = buildPath((p) => p.perToneMeanDice[tone]);
            if (!path) return null;
            return (
              <path
                key={tone}
                d={path}
                fill="none"
                stroke={TONE_LINE_COLOR[tone]}
                strokeWidth={1.75}
                opacity={0.85}
              />
            );
          })}

          {/* Global mean curve */}
          <path
            d={buildPath((p) => p.globalMeanDice)}
            fill="none"
            stroke="#0F172A"
            strokeWidth={2.5}
            strokeDasharray="6 3"
          />

          {/* Hover vertical line & interactive targets */}
          {hoverIdx !== null && (
            <line
              x1={xFor(hoverIdx)}
              y1={padT}
              x2={xFor(hoverIdx)}
              y2={H - padB}
              stroke="#2563EB"
              strokeWidth={1}
            />
          )}

          {pts.map((p, idx) => (
            <rect
              key={p.threshold}
              x={xFor(idx) - plotW / (pts.length * 2)}
              y={padT}
              width={plotW / pts.length}
              height={plotH}
              fill="transparent"
              className="cursor-crosshair"
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
            />
          ))}
        </svg>
      </div>

      {/* Legend + Hover Readout */}
      <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1.5 font-medium text-slate-900">
            <span className="w-4 h-0.5 bg-slate-900 inline-block" /> Global Mean
          </span>
          {FITZPATRICK_TONES.map((t) => (
            <span key={t} className="flex items-center gap-1.5 text-slate-600 font-mono">
              <span
                className="w-3 h-0.5 inline-block"
                style={{ backgroundColor: TONE_LINE_COLOR[t] }}
              />
              {TONE_ROMAN[t]}
            </span>
          ))}
        </div>
        <div className="font-mono text-slate-700 tabular-nums">
          {activePoint
            ? `t=${activePoint.threshold.toFixed(2)} · Global=${activePoint.globalMeanDice !== null ? activePoint.globalMeanDice.toFixed(3) : 'N/A'}`
            : 'Hover chart to inspect threshold values'}
        </div>
      </div>
    </div>
  );
};

function computeBoxQuartiles(vals: number[]) {
  if (vals.length === 0) return null;
  const s = [...vals].sort((a, b) => a - b);
  const q = (p: number) => {
    const pos = (s.length - 1) * p;
    const base = Math.floor(pos);
    const rest = pos - base;
    return s[base + 1] !== undefined ? s[base] + rest * (s[base + 1] - s[base]) : s[base];
  };
  return {
    min: s[0],
    q1: q(0.25),
    med: q(0.5),
    q3: q(0.75),
    max: s[s.length - 1],
    mean: vals.reduce((a, b) => a + b, 0) / vals.length,
  };
}

export const SubgroupBoxPlotChart: React.FC<{
  groupStats: GroupSummaryStats[];
  metric: 'dice' | 'iou';
  isSimulated: boolean;
}> = ({ groupStats, metric, isSimulated }) => {
  const W = 640;
  const H = 265;
  const padL = 48;
  const padR = 20;
  const padT = 22;
  const padB = 46;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const yFor = (v: number) => padT + (1 - v) * plotH;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Held-Out Test {metric === 'dice' ? 'Dice' : 'IoU'} Distribution by Fitzpatrick Group
            {isSimulated ? ' · SIMULATED' : ''}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Side-by-side box plots: Global Baseline (slate) vs Per-Tone Threshold (cobalt). Groups with n &lt; {MIN_VALID_GROUP_N} are marked not valid for comparison.
          </p>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-64 min-w-[480px]">
          {[0, 0.25, 0.5, 0.75, 1].map((v) => {
            const y = yFor(v);
            return (
              <g key={v}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#E2E8F0" strokeWidth={1} />
                <text x={padL - 6} y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                  {v.toFixed(2)}
                </text>
              </g>
            );
          })}

          {groupStats.map((g, idx) => {
            const center = padL + ((idx + 0.5) / groupStats.length) * plotW;
            const gVals = metric === 'dice' ? g.globalDiceValues : g.globalIouValues;
            const pVals = metric === 'dice' ? g.perToneDiceValues : g.perToneIouValues;
            const gBox = computeBoxQuartiles(gVals);
            const pBox = computeBoxQuartiles(pVals);

            const drawBox = (
              box: ReturnType<typeof computeBoxQuartiles>,
              cx: number,
              stroke: string,
              fill: string
            ) => {
              if (!box) return null;
              const yMin = yFor(box.min);
              const yMax = yFor(box.max);
              const yQ1 = yFor(box.q1);
              const yQ3 = yFor(box.q3);
              const yMed = yFor(box.med);
              const yMean = yFor(box.mean);
              return (
                <g>
                  <line x1={cx} y1={yMax} x2={cx} y2={yMin} stroke={stroke} strokeWidth={1.25} />
                  <line x1={cx - 6} y1={yMax} x2={cx + 6} y2={yMax} stroke={stroke} strokeWidth={1.25} />
                  <line x1={cx - 6} y1={yMin} x2={cx + 6} y2={yMin} stroke={stroke} strokeWidth={1.25} />
                  <rect
                    x={cx - 10}
                    y={yQ3}
                    width={20}
                    height={Math.max(2, yQ1 - yQ3)}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={1.5}
                    rx={2}
                  />
                  <line x1={cx - 10} y1={yMed} x2={cx + 10} y2={yMed} stroke={stroke} strokeWidth={2} />
                  <circle cx={cx} cy={yMean} r={2.5} fill={stroke} />
                </g>
              );
            };

            return (
              <g key={g.tone}>
                {drawBox(gBox, center - 14, '#475569', 'rgba(100,116,139,0.22)')}
                {drawBox(pBox, center + 14, '#2563EB', 'rgba(37,99,235,0.22)')}
                <text
                  x={center}
                  y={H - 24}
                  textAnchor="middle"
                  className="fill-slate-800 text-[11px] font-medium"
                >
                  Type {g.roman} (n={g.n})
                </text>
                {!g.validForComparison && g.n > 0 && (
                  <text
                    x={center}
                    y={H - 10}
                    textAnchor="middle"
                    className="fill-amber-700 text-[9px] font-mono"
                  >
                    n&lt;{MIN_VALID_GROUP_N} invalid
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="mt-2 pt-2 border-t border-slate-100 flex items-center gap-5 text-xs text-slate-600">
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 bg-slate-500/25 border border-slate-600 inline-block rounded-xs" />
          Global Threshold
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 bg-blue-600/25 border border-blue-600 inline-block rounded-xs" />
          Per-Tone Threshold
        </span>
        <span className="text-slate-400">·</span>
        <span>Dot = mean, bar = median, box = IQR</span>
      </div>
    </div>
  );
};
