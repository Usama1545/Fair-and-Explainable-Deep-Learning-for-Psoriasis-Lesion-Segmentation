import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AnalysisResults,
  DatasetRow,
  LoadedImageAsset,
  LoadedMask,
  LoadedProbMap,
  TONE_ROMAN,
} from '../types/fairness';
import { computeCaseMetrics } from '../lib/segmentation';
import { Eye, Layers, Sparkles, AlertTriangle, RotateCw } from 'lucide-react';

interface MaskViewerPanelProps {
  selectedMd5: string | null;
  onSelectMd5: (md5: string) => void;
  psoriasisRows: DatasetRow[];
  images: Map<string, LoadedImageAsset>;
  masks: Map<string, LoadedMask>;
  probMaps: Map<string, LoadedProbMap>;
  analysis: AnalysisResults | null;
}

const PRESET_QUESTIONS = [
  'Where do the predicted and ground-truth boundaries disagree?',
  'How does switching from the global threshold to the per-tone threshold change FP and FN regions?',
  'What uncertainty or data-quality caveats apply to this case?',
];

export const MaskViewerPanel: React.FC<MaskViewerPanelProps> = ({
  selectedMd5,
  onSelectMd5,
  psoriasisRows,
  images,
  masks,
  probMaps,
  analysis,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [opacity, setOpacity] = useState<number>(0.65);
  const [strategyMode, setStrategyMode] = useState<'global' | 'per_tone' | 'custom'>('per_tone');
  const [customThreshold, setCustomThreshold] = useState<number>(0.5);
  const [showBaseImage, setShowBaseImage] = useState<boolean>(true);
  const [showBoxes, setShowBoxes] = useState<boolean>(true);

  const [question, setQuestion] = useState<string>(PRESET_QUESTIONS[0]);
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);
  const [aiModelName, setAiModelName] = useState<string | null>(null);

  const evaluableHashes = useMemo(() => {
    const out: string[] = [];
    for (const [md5, m] of masks.entries()) {
      const p = probMaps.get(md5);
      if (p && p.width === m.width && p.height === m.height) {
        out.push(md5);
      }
    }
    return out;
  }, [masks, probMaps]);

  const activeMd5 = useMemo(() => {
    if (selectedMd5 && masks.has(selectedMd5) && probMaps.has(selectedMd5)) {
      return selectedMd5;
    }
    return evaluableHashes[0] ?? null;
  }, [selectedMd5, evaluableHashes, masks, probMaps]);

  const activeRow = useMemo(
    () => psoriasisRows.find((r) => r.md5hash === activeMd5) ?? null,
    [psoriasisRows, activeMd5]
  );

  const activePair = useMemo(
    () => analysis?.allCases.find((c) => c.md5hash === activeMd5) ?? null,
    [analysis, activeMd5]
  );

  const activeMask = activeMd5 ? masks.get(activeMd5) ?? null : null;
  const activeProb = activeMd5 ? probMaps.get(activeMd5) ?? null : null;
  const activeImage = activeMd5 ? images.get(activeMd5) ?? null : null;

  const activeThreshold = useMemo(() => {
    if (strategyMode === 'custom') return customThreshold;
    if (strategyMode === 'global') return analysis?.globalThreshold ?? 0.5;
    if (activePair) return activePair.perToneMetrics.thresholdUsed;
    return analysis?.globalThreshold ?? 0.5;
  }, [strategyMode, customThreshold, analysis, activePair]);

  const liveMetrics = useMemo(() => {
    if (!activeMask || !activeProb || !activeMd5) return null;
    if (activeMask.width !== activeProb.width || activeMask.height !== activeProb.height) {
      return null;
    }
    const toneVal =
      activeRow && activeRow.fitzpatrick_scale >= 1 && activeRow.fitzpatrick_scale <= 6
        ? (activeRow.fitzpatrick_scale as 1 | 2 | 3 | 4 | 5 | 6)
        : 3;
    return computeCaseMetrics({
      md5hash: activeMd5,
      tone: toneVal,
      centaurTone: activeRow?.fitzpatrick_centaur ?? -1,
      qc: activeRow?.qc ?? '',
      split: activePair?.split ?? 'test',
      mask: activeMask,
      prob: activeProb,
      threshold: activeThreshold,
    });
  }, [activeMask, activeProb, activeMd5, activeRow, activePair, activeThreshold]);

  // Clear stale AI response when switching cases
  useEffect(() => {
    setAiSuggestion(null);
    setAiError(null);
  }, [activeMd5]);

  // Draw overlay canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !activeMask || !activeProb || !liveMetrics) return;

    const w = activeMask.width;
    const h = activeMask.height;
    const displaySize = 440;
    canvas.width = displaySize;
    canvas.height = displaySize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, displaySize, displaySize);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, displaySize, displaySize);

    const drawOverlayAndBoxes = () => {
      // Build pixel overlay on an offscreen native-resolution canvas
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const octx = off.getContext('2d');
      if (octx) {
        const imgData = octx.createImageData(w, h);
        const alphaByte = Math.round(opacity * 255);
        const total = w * h;
        for (let i = 0; i < total; i++) {
          const gt = activeMask.binary[i] === 1;
          const pred = activeProb.probs[i] >= activeThreshold;
          const p = i * 4;
          if (gt && pred) {
            // Overlap = Yellow (#EAB308)
            imgData.data[p] = 234;
            imgData.data[p + 1] = 179;
            imgData.data[p + 2] = 8;
            imgData.data[p + 3] = alphaByte;
          } else if (gt && !pred) {
            // Ground Truth only (FN) = Green (#22C55E)
            imgData.data[p] = 34;
            imgData.data[p + 1] = 197;
            imgData.data[p + 2] = 94;
            imgData.data[p + 3] = alphaByte;
          } else if (!gt && pred) {
            // Prediction only (FP) = Red (#EF4444)
            imgData.data[p] = 239;
            imgData.data[p + 1] = 68;
            imgData.data[p + 2] = 68;
            imgData.data[p + 3] = alphaByte;
          } else {
            imgData.data[p + 3] = 0;
          }
        }
        octx.putImageData(imgData, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(off, 0, 0, displaySize, displaySize);
      }

      if (showBoxes) {
        const sx = displaySize / w;
        const sy = displaySize / h;
        ctx.lineWidth = 2;
        ctx.font = '600 11px "IBM Plex Mono", monospace';

        const drawBox = (
          box: (typeof liveMetrics.fpRegions)[number],
          color: string,
          dashed: boolean
        ) => {
          const bx = box.x * sx;
          const by = box.y * sy;
          const bw = Math.max(8, box.w * sx);
          const bh = Math.max(8, box.h * sy);

          ctx.save();
          ctx.strokeStyle = color;
          if (dashed) ctx.setLineDash([5, 3]);
          ctx.strokeRect(bx, by, bw, bh);
          ctx.restore();

          const label = `${box.type} ${box.areaPct}%`;
          const tw = ctx.measureText(label).width + 8;
          const ly = by > 18 ? by - 18 : by + 2;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
          ctx.fillRect(bx, ly, tw, 16);
          ctx.fillStyle = color;
          ctx.fillText(label, bx + 4, ly + 12);
        };

        liveMetrics.fpRegions.forEach((b) => drawBox(b, '#FCA5A5', false));
        liveMetrics.fnRegions.forEach((b) => drawBox(b, '#86EFAC', true));
      }
    };

    const imgSrc = activeImage?.dataUrl || activeRow?.localImageUrl;
    if (showBaseImage && imgSrc) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, displaySize, displaySize);
        drawOverlayAndBoxes();
      };
      img.onerror = () => {
        drawOverlayAndBoxes();
      };
      img.src = imgSrc;
    } else {
      drawOverlayAndBoxes();
    }
  }, [
    activeMask,
    activeProb,
    activeImage,
    activeRow,
    liveMetrics,
    opacity,
    activeThreshold,
    showBaseImage,
    showBoxes,
  ]);

  const askAssistant = async (promptText?: string) => {
    if (!liveMetrics || !activeMd5) return;
    const q = (promptText ?? question).trim();
    if (!q) return;

    setAiLoading(true);
    setAiError(null);

    const caseContext = {
      md5hash: activeMd5,
      fitzpatrick_scale: activeRow?.fitzpatrick_scale ?? 'unknown',
      fitzpatrick_scale_roman:
        activeRow && activeRow.fitzpatrick_scale >= 1 && activeRow.fitzpatrick_scale <= 6
          ? TONE_ROMAN[activeRow.fitzpatrick_scale as 1 | 2 | 3 | 4 | 5 | 6]
          : 'unlabelled',
      fitzpatrick_centaur: activeRow?.fitzpatrick_centaur ?? -1,
      annotatorDisagreement:
        activeRow &&
        activeRow.fitzpatrick_scale >= 1 &&
        activeRow.fitzpatrick_centaur >= 1
          ? Math.abs(activeRow.fitzpatrick_scale - activeRow.fitzpatrick_centaur)
          : null,
      split: activePair?.split ?? 'unassigned',
      isSimulated: liveMetrics.isSimulated,
      activeStrategy: strategyMode,
      activeThreshold: liveMetrics.thresholdUsed,
      computedMetricsAtActiveThreshold: {
        dice: liveMetrics.dice,
        iou: liveMetrics.iou,
        emptyStatus: liveMetrics.emptyStatus,
        truePositiveAreaPct: liveMetrics.tpPct,
        falsePositiveAreaPct: liveMetrics.fpPct,
        falseNegativeAreaPct: liveMetrics.fnPct,
        falsePositiveRegions: liveMetrics.fpRegions,
        falseNegativeRegions: liveMetrics.fnRegions,
        boundarySummary: liveMetrics.boundarySummary,
      },
      strategyComparison: activePair
        ? {
            globalThreshold: activePair.globalMetrics.thresholdUsed,
            globalDice: activePair.globalMetrics.dice,
            globalIou: activePair.globalMetrics.iou,
            globalFpPct: activePair.globalMetrics.fpPct,
            globalFnPct: activePair.globalMetrics.fnPct,
            perToneThreshold: activePair.perToneMetrics.thresholdUsed,
            perToneDice: activePair.perToneMetrics.dice,
            perToneIou: activePair.perToneMetrics.iou,
            perToneFpPct: activePair.perToneMetrics.fpPct,
            perToneFnPct: activePair.perToneMetrics.fnPct,
          }
        : null,
    };

    try {
      const res = await fetch('/api/ai/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, caseContext }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Request failed with status ${res.status}`);
      }
      setAiSuggestion(data.suggestion);
      setAiModelName(data.model || 'gemini-4-hydrogen');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Failed to reach AI review endpoint.');
    } finally {
      setAiLoading(false);
    }
  };

  if (evaluableHashes.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
        <Layers className="w-8 h-8 text-slate-400 mx-auto mb-3" />
        <h3 className="text-base font-semibold text-slate-900">
          Masks Pending — Viewer Unavailable
        </h3>
        <p className="text-sm text-slate-600 max-w-lg mx-auto mt-1.5">
          Upload matching ground-truth PNG masks and probability maps (PNG or .npy) by md5hash on the Inputs screen, or enable Illustrative Simulation mode to inspect overlay boundaries.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Case Selector */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Eye className="w-4 h-4 text-slate-500 shrink-0" />
          <label htmlFor="viewer-case-select" className="text-sm font-medium text-slate-700">
            Selected Case:
          </label>
          <select
            id="viewer-case-select"
            value={activeMd5 ?? ''}
            onChange={(e) => onSelectMd5(e.target.value)}
            className="text-sm font-mono bg-slate-50 border border-slate-200 rounded-md px-3 py-1.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {evaluableHashes.map((h) => {
              const row = psoriasisRows.find((r) => r.md5hash === h);
              const toneStr =
                row && row.fitzpatrick_scale >= 1 && row.fitzpatrick_scale <= 6
                  ? `Type ${TONE_ROMAN[row.fitzpatrick_scale as 1 | 2 | 3 | 4 | 5 | 6]}`
                  : 'Unlabelled';
              return (
                <option key={h} value={h}>
                  {h} ({toneStr})
                </option>
              );
            })}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 font-mono">
          <span>
            Tone:{' '}
            {activeRow && activeRow.fitzpatrick_scale >= 1 && activeRow.fitzpatrick_scale <= 6
              ? `Type ${TONE_ROMAN[activeRow.fitzpatrick_scale as 1 | 2 | 3 | 4 | 5 | 6]}`
              : 'Unlabelled (-1)'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Centaur:{' '}
            {activeRow && activeRow.fitzpatrick_centaur >= 1 && activeRow.fitzpatrick_centaur <= 6
              ? `Type ${TONE_ROMAN[activeRow.fitzpatrick_centaur as 1 | 2 | 3 | 4 | 5 | 6]}`
              : 'N/A'}
          </span>
          <span aria-hidden="true">·</span>
          <span>Split: {activePair?.split ?? 'unassigned'}</span>
          {liveMetrics?.isSimulated && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-700 font-semibold">SIMULATED</span>
            </>
          )}
        </div>
      </div>

      {/* Main Split: Canvas Left | Computed Fact + AI Support Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Canvas & Overlay Controls */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Segmentation Overlay & Failure Regions
            </h3>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {activeMask?.width}×{activeMask?.height} px · t = {activeThreshold.toFixed(2)}
            </span>
          </div>

          <div className="flex justify-center bg-slate-950 rounded-md overflow-hidden border border-slate-200">
            <canvas
              ref={canvasRef}
              className="w-full max-w-[440px] aspect-square block cursor-crosshair"
            />
          </div>

          {/* Color Legend */}
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-green-500 inline-block" />
              Ground Truth only (FN)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-red-500 inline-block" />
              Prediction only (FP)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-yellow-500 inline-block" />
              Overlap (TP)
            </span>
          </div>

          {/* Controls */}
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-600 mr-1">Threshold Strategy:</span>
              {(['global', 'per_tone', 'custom'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setStrategyMode(mode)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    strategyMode === mode
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {mode === 'global'
                    ? `Global (${(analysis?.globalThreshold ?? 0.5).toFixed(2)})`
                    : mode === 'per_tone'
                    ? `Per-Tone (${(activePair?.perToneMetrics.thresholdUsed ?? 0.5).toFixed(2)})`
                    : 'Custom Sweep'}
                </button>
              ))}
            </div>

            {strategyMode === 'custom' && (
              <div className="flex items-center gap-3">
                <label htmlFor="custom-thresh" className="text-xs text-slate-600 w-32">
                  Custom t = {customThreshold.toFixed(2)}
                </label>
                <input
                  id="custom-thresh"
                  type="range"
                  min={0.05}
                  max={0.95}
                  step={0.05}
                  value={customThreshold}
                  onChange={(e) => setCustomThreshold(Number(e.target.value))}
                  className="flex-1 accent-blue-600"
                />
              </div>
            )}

            <div className="flex items-center gap-3">
              <label htmlFor="overlay-opacity" className="text-xs text-slate-600 w-32">
                Overlay Opacity: {Math.round(opacity * 100)}%
              </label>
              <input
                id="overlay-opacity"
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={opacity}
                onChange={(e) => setOpacity(Number(e.target.value))}
                className="flex-1 accent-blue-600"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showBaseImage}
                  onChange={(e) => setShowBaseImage(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Show base skin image
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showBoxes}
                  onChange={(e) => setShowBoxes(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Show FP/FN bounding boxes
              </label>
            </div>
          </div>
        </div>

        {/* Right: Computed Fact + Model Suggestion (Gemini) */}
        <div className="lg:col-span-6 space-y-5">
          {/* Computed Fact Panel */}
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Computed Fact — Pixel Overlap & Region Metrics
              </h3>
              <span className="text-xs font-mono text-slate-500">
                {liveMetrics?.isSimulated ? 'SIMULATED PIXELS' : 'COMPUTED FROM UPLOAD'}
              </span>
            </div>

            {liveMetrics && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                  <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                    <div className="text-[11px] text-slate-500">Dice</div>
                    <div className="text-lg font-mono font-semibold text-slate-900 tabular-nums">
                      {liveMetrics.dice !== null ? liveMetrics.dice.toFixed(4) : 'Undef.'}
                    </div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                    <div className="text-[11px] text-slate-500">IoU</div>
                    <div className="text-lg font-mono font-semibold text-slate-900 tabular-nums">
                      {liveMetrics.iou !== null ? liveMetrics.iou.toFixed(4) : 'Undef.'}
                    </div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                    <div className="text-[11px] text-slate-500">False Pos Area</div>
                    <div className="text-lg font-mono font-semibold text-red-700 tabular-nums">
                      {liveMetrics.fpPct.toFixed(2)}%
                    </div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                    <div className="text-[11px] text-slate-500">False Neg Area</div>
                    <div className="text-lg font-mono font-semibold text-emerald-700 tabular-nums">
                      {liveMetrics.fnPct.toFixed(2)}%
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-700 leading-relaxed mb-3">
                  {liveMetrics.boundarySummary}
                </p>

                {(liveMetrics.fpRegions.length > 0 || liveMetrics.fnRegions.length > 0) && (
                  <div className="border-t border-slate-100 pt-3">
                    <div className="text-xs font-medium text-slate-700 mb-2">
                      Detected Failure Bounding Boxes
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
                      {liveMetrics.fpRegions.map((r, i) => (
                        <div
                          key={`fp-${i}`}
                          className="bg-red-50/60 border border-red-200 rounded px-2.5 py-1.5 text-red-900"
                        >
                          FP #{i + 1}: {r.areaPct}% ({r.areaPixels} px) · {r.locationLabel}
                        </div>
                      ))}
                      {liveMetrics.fnRegions.map((r, i) => (
                        <div
                          key={`fn-${i}`}
                          className="bg-emerald-50/60 border border-emerald-200 rounded px-2.5 py-1.5 text-emerald-900"
                        >
                          FN #{i + 1}: {r.areaPct}% ({r.areaPixels} px) · {r.locationLabel}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Model Suggestion Panel (Gemini) */}
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-center justify-between gap-3 mb-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Model Suggestion — AI Review Assistant
                </h3>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Not ground truth · No diagnosis
              </span>
            </div>

            <p className="text-xs text-slate-500 mb-3">
              Explains boundary disagreements strictly from the structured metrics and region coordinates above.
            </p>

            <div className="flex flex-wrap gap-1.5 mb-3">
              {PRESET_QUESTIONS.map((pq) => (
                <button
                  key={pq}
                  type="button"
                  onClick={() => {
                    setQuestion(pq);
                    void askAssistant(pq);
                  }}
                  className="text-left text-xs px-2.5 py-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                >
                  {pq}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void askAssistant();
                }}
                placeholder="Ask about boundary overlap, FP/FN regions, or threshold shift..."
                className="flex-1 text-sm border border-slate-200 rounded-md px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="button"
                disabled={aiLoading || !liveMetrics}
                onClick={() => void askAssistant()}
                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {aiLoading ? 'Analyzing...' : 'Explain Case'}
              </button>
            </div>

            {aiError && (
              <div className="mt-3 p-3 bg-rose-50 border border-rose-200 rounded-md flex items-start justify-between gap-3">
                <div className="flex items-start gap-2 text-xs text-rose-800">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{aiError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void askAssistant()}
                  className="flex items-center gap-1 text-xs font-medium text-rose-900 hover:underline whitespace-nowrap shrink-0"
                >
                  <RotateCw className="w-3 h-3" /> Retry
                </button>
              </div>
            )}

            {aiSuggestion && (
              <div className="mt-3 p-4 bg-slate-50 border border-slate-200 rounded-md space-y-2">
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                  <span>MODEL SUGGESTION ({aiModelName})</span>
                  <span>BOUNDARY AUDIT ONLY</span>
                </div>
                <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                  {aiSuggestion}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
