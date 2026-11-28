import React, { useMemo, useState } from 'react';
import {
  AnalysisResults,
  CaseHistoryEntry,
  DatasetRow,
  HumanReviewDecision,
  TONE_ROMAN,
} from '../types/fairness';
import { Check, Eye, ShieldAlert } from 'lucide-react';

interface ReviewAndHistoryScreenProps {
  psoriasisRows: DatasetRow[];
  analysis: AnalysisResults | null;
  decisions: Map<string, HumanReviewDecision>;
  history: CaseHistoryEntry[];
  onSubmitDecision: (decision: HumanReviewDecision) => void;
  onInspectCase: (md5hash: string) => void;
}

export const ReviewAndHistoryScreen: React.FC<ReviewAndHistoryScreenProps> = ({
  psoriasisRows,
  analysis,
  decisions,
  history,
  onSubmitDecision,
  onInspectCase,
}) => {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [subTab, setSubTab] = useState<'queue' | 'history'>('queue');

  const reviewQueue = useMemo(() => {
    const queued: Array<{
      md5hash: string;
      toneText: string;
      centaurText: string;
      dice: number | null;
      flags: string[];
      canInspect: boolean;
    }> = [];

    const caseMap = new Map(analysis?.allCases.map((c) => [c.md5hash, c]) ?? []);

    // 1. Flag evaluable cases with low Dice, empty flags, or annotator disagreement
    if (analysis) {
      for (const c of analysis.allCases) {
        const flags: string[] = [];
        const d = c.perToneMetrics.dice;
        if (d !== null && d < 0.6) {
          flags.push(`Low Dice (${d.toFixed(3)})`);
        }
        if (c.perToneMetrics.emptyStatus !== 'valid') {
          flags.push(
            c.perToneMetrics.emptyStatus === 'both_empty_excluded'
              ? 'Both masks empty'
              : 'Single empty mask (Dice=0)'
          );
        }
        if (
          c.centaurTone >= 1 &&
          c.centaurTone <= 6 &&
          Math.abs(c.tone - c.centaurTone) >= 1
        ) {
          flags.push(
            `Tone disagreement (Scale ${TONE_ROMAN[c.tone]} vs Centaur ${TONE_ROMAN[c.centaurTone as 1 | 2 | 3 | 4 | 5 | 6]})`
          );
        }
        if (flags.length > 0) {
          queued.push({
            md5hash: c.md5hash,
            toneText: `Type ${TONE_ROMAN[c.tone]}`,
            centaurText:
              c.centaurTone >= 1 && c.centaurTone <= 6
                ? `Type ${TONE_ROMAN[c.centaurTone as 1 | 2 | 3 | 4 | 5 | 6]}`
                : 'N/A',
            dice: d,
            flags,
            canInspect: true,
          });
        }
      }
    }

    // 2. Also queue unlabelled (-1) or large annotator disagreement rows from CSV (capped cleanly for UI responsiveness)
    for (const r of psoriasisRows) {
      if (queued.length >= 120) break;
      if (caseMap.has(r.md5hash)) continue;
      const flags: string[] = [];
      if (r.isUnlabelled) {
        flags.push('Missing tone label (-1)');
      } else if (
        r.fitzpatrick_centaur >= 1 &&
        r.fitzpatrick_centaur <= 6 &&
        Math.abs(r.fitzpatrick_scale - r.fitzpatrick_centaur) >= 2
      ) {
        flags.push(
          `Large annotator disagreement (${r.fitzpatrick_scale} vs ${r.fitzpatrick_centaur})`
        );
      }

      if (flags.length > 0) {
        queued.push({
          md5hash: r.md5hash,
          toneText: r.isUnlabelled
            ? 'Unlabelled (-1)'
            : `Type ${TONE_ROMAN[r.fitzpatrick_scale as 1 | 2 | 3 | 4 | 5 | 6]}`,
          centaurText:
            r.fitzpatrick_centaur >= 1 && r.fitzpatrick_centaur <= 6
              ? `Type ${TONE_ROMAN[r.fitzpatrick_centaur as 1 | 2 | 3 | 4 | 5 | 6]}`
              : 'N/A',
          dice: null,
          flags,
          canInspect: false,
        });
      }
    }

    return queued;
  }, [analysis, psoriasisRows]);

  const handleDecision = (
    md5hash: string,
    action: 'accepted' | 'overridden',
    flags: string[]
  ) => {
    onSubmitDecision({
      md5hash,
      action,
      reason: flags.join('; '),
      note: (notes[md5hash] ?? '').trim(),
      timestamp: new Date().toISOString(),
      isGroundTruth: false,
    });
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Human Review Queue & Case Audit History
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Cases with low Dice (&lt;0.60), annotator tone disagreement, or missing labels (-1) are queued for human audit. Overrides are logged with timestamps and are never treated as ground truth.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          <button
            type="button"
            onClick={() => setSubTab('queue')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'queue'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Review Queue ({reviewQueue.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'history'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Session Case History ({history.length})
          </button>
        </div>
      </div>

      {subTab === 'queue' ? (
        reviewQueue.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-600">
            No flagged review items yet. Load the CSV dataset and segmentation pairs (or enable Illustrative Simulation) to populate the audit queue.
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3 font-medium">md5hash</th>
                    <th className="py-2.5 px-3 font-medium">Scale / Centaur</th>
                    <th className="py-2.5 px-3 font-medium text-right">Per-Tone Dice</th>
                    <th className="py-2.5 px-3 font-medium">Audit Triggers</th>
                    <th className="py-2.5 px-3 font-medium">Reviewer Note</th>
                    <th className="py-2.5 px-3 font-medium text-right">Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reviewQueue.map((item) => {
                    const existing = decisions.get(item.md5hash);
                    return (
                      <tr key={item.md5hash} className="hover:bg-slate-50 align-top">
                        <td className="py-2.5 px-3 font-mono text-slate-900">
                          {item.md5hash}
                          {item.canInspect && (
                            <button
                              type="button"
                              onClick={() => onInspectCase(item.md5hash)}
                              className="mt-1 flex items-center gap-1 text-[11px] font-sans text-blue-600 hover:underline"
                            >
                              <Eye className="w-3 h-3" /> Open Mask Viewer
                            </button>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {item.toneText} / {item.centaurText}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                          {item.dice !== null ? item.dice.toFixed(4) : 'Masks pending'}
                        </td>
                        <td className="py-2.5 px-3 text-amber-800">
                          {item.flags.join(' · ')}
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="text"
                            value={notes[item.md5hash] ?? existing?.note ?? ''}
                            onChange={(e) =>
                              setNotes((prev) => ({
                                ...prev,
                                [item.md5hash]: e.target.value,
                              }))
                            }
                            placeholder="Optional rationale..."
                            className="w-44 text-xs border border-slate-200 rounded px-2 py-1 text-slate-800"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="flex flex-col items-end gap-1.5">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  handleDecision(item.md5hash, 'accepted', item.flags)
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                                  existing?.action === 'accepted'
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                                }`}
                              >
                                <Check className="w-3 h-3" /> Accept
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleDecision(item.md5hash, 'overridden', item.flags)
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                                  existing?.action === 'overridden'
                                    ? 'bg-amber-600 text-white border-amber-600'
                                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                                }`}
                              >
                                <ShieldAlert className="w-3 h-3" /> Override
                              </button>
                            </div>
                            {existing && (
                              <span className="text-[10px] font-mono text-slate-500">
                                {existing.action.toUpperCase()} · {existing.timestamp.slice(0, 19)}Z · not ground truth
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : history.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-600">
          No processed cases logged in this session yet.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto max-h-[520px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2 px-3 font-medium">Timestamp</th>
                  <th className="py-2 px-3 font-medium">md5hash</th>
                  <th className="py-2 px-3 font-medium">Tone / Split</th>
                  <th className="py-2 px-3 font-medium text-right">Global / Per-Tone Dice</th>
                  <th className="py-2 px-3 font-medium">Flags</th>
                  <th className="py-2 px-3 font-medium">Reviewer Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {history.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50">
                    <td className="py-2 px-3 text-slate-500 whitespace-nowrap">
                      {entry.timestamp.slice(11, 19)}Z
                    </td>
                    <td className="py-2 px-3 text-slate-900">{entry.md5hash}</td>
                    <td className="py-2 px-3 font-sans text-slate-700">
                      {entry.tone >= 1 && entry.tone <= 6
                        ? `Type ${TONE_ROMAN[entry.tone as 1 | 2 | 3 | 4 | 5 | 6]}`
                        : 'Unlabelled'}{' '}
                      · {entry.split}
                    </td>
                    <td className="py-2 px-3 text-right text-slate-800">
                      {entry.globalDice !== null ? entry.globalDice.toFixed(3) : '—'} /{' '}
                      {entry.perToneDice !== null ? entry.perToneDice.toFixed(3) : '—'}
                    </td>
                    <td className="py-2 px-3 font-sans text-slate-600">
                      {entry.flags.length > 0 ? entry.flags.join(', ') : 'None'}
                    </td>
                    <td className="py-2 px-3 font-sans text-slate-700">
                      {entry.decision
                        ? `${entry.decision.action.toUpperCase()} (${entry.decision.timestamp.slice(11, 19)}Z, not GT)`
                        : 'Pending'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
