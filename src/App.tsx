import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AnalysisResults,
  CaseHistoryEntry,
  DatasetRow,
  DatasetSummary,
  FIXED_SPLIT_SEED,
  HumanReviewDecision,
  LoadedImageAsset,
  LoadedMask,
  LoadedProbMap,
  ValidationIssue,
} from './types/fairness';
import { parseFitzpatrickCsv, toRawGitHubUrl } from './lib/csv';
import {
  decodeMaskFile,
  decodeProbMapFile,
  decodeSkinImageFile,
} from './lib/imageIO';
import { runThresholdAnalysis } from './lib/analysis';
import { generateIllustrativeSimulation } from './lib/simulation';
import { buildMarkdownReport, triggerTextDownload } from './lib/exports';
import { InputsScreen } from './components/InputsScreen';
import { AnalysisResultsScreen } from './components/AnalysisResultsScreen';
import { MaskViewerPanel } from './components/MaskViewerPanel';
import { DashboardScreen } from './components/DashboardScreen';
import { ReviewAndHistoryScreen } from './components/ReviewAndHistoryScreen';
import { TestsAndAboutScreen } from './components/TestsAndAboutScreen';
import {
  BarChart3,
  BookOpen,
  ClipboardCheck,
  Database,
  Eye,
  FlaskConical,
  SlidersHorizontal,
} from 'lucide-react';

type ScreenId =
  | 'inputs'
  | 'analysis'
  | 'viewer'
  | 'dashboard'
  | 'review'
  | 'tests'
  | 'about';

const HISTORY_STORAGE_KEY = 'fitzpatrick_fairness_history_v1';
const DECISIONS_STORAGE_KEY = 'fitzpatrick_fairness_decisions_v1';

export default function App() {
  const [activeScreen, setActiveScreen] = useState<ScreenId>('inputs');
  const [selectedMd5, setSelectedMd5] = useState<string | null>(null);

  const [psoriasisRows, setPsoriasisRows] = useState<DatasetRow[]>([]);
  const [datasetSummary, setDatasetSummary] = useState<DatasetSummary | null>(null);
  const [issues, setIssues] = useState<ValidationIssue[]>([]);

  const [csvLoading, setCsvLoading] = useState<boolean>(false);
  const [csvError, setCsvError] = useState<string | null>(null);

  const [images, setImages] = useState<Map<string, LoadedImageAsset>>(new Map());
  const [masks, setMasks] = useState<Map<string, LoadedMask>>(new Map());
  const [probMaps, setProbMaps] = useState<Map<string, LoadedProbMap>>(new Map());
  const [isSimulationMode, setIsSimulationMode] = useState<boolean>(false);

  const [decisions, setDecisions] = useState<Map<string, HumanReviewDecision>>(() => {
    try {
      const raw = sessionStorage.getItem(DECISIONS_STORAGE_KEY);
      if (raw) {
        const entries = JSON.parse(raw) as Array<[string, HumanReviewDecision]>;
        return new Map(entries);
      }
    } catch {
      // ignore storage errors
    }
    return new Map();
  });

  const [history, setHistory] = useState<CaseHistoryEntry[]>(() => {
    try {
      const raw = sessionStorage.getItem(HISTORY_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as CaseHistoryEntry[];
    } catch {
      // ignore storage errors
    }
    return [];
  });

  useEffect(() => {
    try {
      sessionStorage.setItem(
        DECISIONS_STORAGE_KEY,
        JSON.stringify(Array.from(decisions.entries()))
      );
    } catch {
      // ignore
    }
  }, [decisions]);

  useEffect(() => {
    try {
      sessionStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
    } catch {
      // ignore
    }
  }, [history]);

  const ingestCsvText = useCallback((csvText: string, sourceName: string) => {
    const parsed = parseFitzpatrickCsv(csvText, sourceName);
    setPsoriasisRows(parsed.psoriasisRows);
    setDatasetSummary(parsed.summary);
    setIssues(parsed.issues);
    setCsvError(null);
  }, []);

  const loadDefaultCsv = useCallback(async () => {
    setCsvLoading(true);
    setCsvError(null);
    try {
      const res = await fetch('/api/dataset/default-csv');
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Server returned status ${res.status}`);
      }
      const payload = (await res.json()) as { csvText: string; sourceUrl: string };
      ingestCsvText(payload.csvText, 'fitzpatrick17k.csv (GitHub)');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load default CSV.';
      setCsvError(msg);
    } finally {
      setCsvLoading(false);
    }
  }, [ingestCsvText]);

  // Auto-load default CSV on initial launch
  useEffect(() => {
    void loadDefaultCsv();
  }, [loadDefaultCsv]);

  const handleLoadCsvUrl = async (rawUrl: string) => {
    setCsvLoading(true);
    setCsvError(null);
    try {
      const target = toRawGitHubUrl(rawUrl);
      const res = await fetch(target);
      if (!res.ok) {
        throw new Error(`Failed to fetch CSV (HTTP ${res.status}).`);
      }
      const text = await res.text();
      ingestCsvText(text, target);
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'Failed to fetch CSV URL.');
    } finally {
      setCsvLoading(false);
    }
  };

  const handleUploadCsvFile = async (file: File) => {
    setCsvLoading(true);
    setCsvError(null);
    try {
      const text = await file.text();
      ingestCsvText(text, file.name);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid CSV file.';
      setCsvError(message);
      setIssues((prev) => [
        {
          id: `csv-err-${Date.now()}`,
          severity: 'error',
          category: file.name.toLowerCase().includes('student_drift')
            ? 'prohibited_dataset'
            : 'invalid_file',
          filename: file.name,
          message,
          recoverable: true,
        },
        ...prev,
      ]);
    } finally {
      setCsvLoading(false);
    }
  };

  const clearSimulationIfNeeded = useCallback(() => {
    if (!isSimulationMode) return;
    setIsSimulationMode(false);
    setImages((prev) => {
      const next = new Map<string, LoadedImageAsset>();
      prev.forEach((v, k) => {
        if (!v.isSimulated) next.set(k, v);
      });
      return next;
    });
    setMasks((prev) => {
      const next = new Map<string, LoadedMask>();
      prev.forEach((v, k) => {
        if (!v.isSimulated) next.set(k, v);
      });
      return next;
    });
    setProbMaps((prev) => {
      const next = new Map<string, LoadedProbMap>();
      prev.forEach((v, k) => {
        if (!v.isSimulated) next.set(k, v);
      });
      return next;
    });
  }, [isSimulationMode]);

  const handleUploadImages = async (fileList: FileList) => {
    clearSimulationIfNeeded();
    const newImages = new Map(images);
    const newIssues: ValidationIssue[] = [];
    const loadedHashes = new Set<string>();

    for (const file of Array.from(fileList)) {
      try {
        const asset = await decodeSkinImageFile(file);
        newImages.set(asset.md5hash, asset);
        loadedHashes.add(asset.md5hash);
      } catch (err) {
        newIssues.push({
          id: `img-err-${file.name}-${Date.now()}`,
          severity: 'error',
          category: 'invalid_file',
          filename: file.name,
          message: err instanceof Error ? err.message : `Failed to load ${file.name}`,
          recoverable: true,
        });
      }
    }

    setImages(newImages);
    if (loadedHashes.size > 0) {
      setPsoriasisRows((prev) =>
        prev.map((row) =>
          loadedHashes.has(row.md5hash)
            ? {
                ...row,
                imageStatus: 'loaded',
                localImageUrl: newImages.get(row.md5hash)?.dataUrl,
              }
            : row
        )
      );
    }
    if (newIssues.length > 0) {
      setIssues((prev) => [...newIssues, ...prev]);
    }
  };

  const handleUploadMasks = async (fileList: FileList) => {
    const baseMasks = isSimulationMode ? new Map<string, LoadedMask>() : new Map(masks);
    const baseProbs = isSimulationMode ? new Map<string, LoadedProbMap>() : probMaps;
    if (isSimulationMode) clearSimulationIfNeeded();

    const newIssues: ValidationIssue[] = [];

    for (const file of Array.from(fileList)) {
      try {
        const mask = await decodeMaskFile(file);
        const existingProb = baseProbs.get(mask.md5hash);
        if (
          existingProb &&
          (existingProb.width !== mask.width || existingProb.height !== mask.height)
        ) {
          newIssues.push({
            id: `dim-mask-${mask.md5hash}-${Date.now()}`,
            severity: 'error',
            category: 'dimension_mismatch',
            md5hash: mask.md5hash,
            filename: file.name,
            message: `Rejected mask "${file.name}" (${mask.width}x${mask.height} px): does not match uploaded probability map (${existingProb.width}x${existingProb.height} px). Silent resizing is disabled.`,
            recoverable: true,
          });
          continue;
        }
        baseMasks.set(mask.md5hash, mask);
      } catch (err) {
        newIssues.push({
          id: `mask-err-${file.name}-${Date.now()}`,
          severity: 'error',
          category: 'invalid_file',
          filename: file.name,
          message: err instanceof Error ? err.message : `Invalid mask file ${file.name}`,
          recoverable: true,
        });
      }
    }

    setMasks(baseMasks);
    if (newIssues.length > 0) {
      setIssues((prev) => [...newIssues, ...prev]);
    }
  };

  const handleUploadProbMaps = async (fileList: FileList) => {
    const baseProbs = isSimulationMode ? new Map<string, LoadedProbMap>() : new Map(probMaps);
    const baseMasks = isSimulationMode ? new Map<string, LoadedMask>() : masks;
    if (isSimulationMode) clearSimulationIfNeeded();

    const newIssues: ValidationIssue[] = [];

    for (const file of Array.from(fileList)) {
      try {
        const prob = await decodeProbMapFile(file);
        const existingMask = baseMasks.get(prob.md5hash);
        if (
          existingMask &&
          (existingMask.width !== prob.width || existingMask.height !== prob.height)
        ) {
          newIssues.push({
            id: `dim-prob-${prob.md5hash}-${Date.now()}`,
            severity: 'error',
            category: 'dimension_mismatch',
            md5hash: prob.md5hash,
            filename: file.name,
            message: `Rejected probability map "${file.name}" (${prob.width}x${prob.height} px): does not match uploaded ground-truth mask (${existingMask.width}x${existingMask.height} px). Silent resizing is disabled.`,
            recoverable: true,
          });
          continue;
        }
        baseProbs.set(prob.md5hash, prob);
      } catch (err) {
        newIssues.push({
          id: `prob-err-${file.name}-${Date.now()}`,
          severity: 'error',
          category: 'invalid_file',
          filename: file.name,
          message:
            err instanceof Error ? err.message : `Invalid probability map ${file.name}`,
          recoverable: true,
        });
      }
    }

    setProbMaps(baseProbs);
    if (newIssues.length > 0) {
      setIssues((prev) => [...newIssues, ...prev]);
    }
  };

  const handleFetchSampleExternalImages = async (limit: number) => {
    const candidates = psoriasisRows
      .filter((r) => r.url && r.imageStatus === 'not_fetched')
      .slice(0, limit);
    if (candidates.length === 0) return;

    setPsoriasisRows((prev) =>
      prev.map((r) =>
        candidates.some((c) => c.md5hash === r.md5hash)
          ? { ...r, imageStatus: 'loading' }
          : r
      )
    );

    await Promise.all(
      candidates.map(
        (cand) =>
          new Promise<void>((resolve) => {
            const img = new Image();
            img.referrerPolicy = 'no-referrer';
            const timer = window.setTimeout(() => {
              setPsoriasisRows((prev) =>
                prev.map((r) =>
                  r.md5hash === cand.md5hash ? { ...r, imageStatus: 'failed' } : r
                )
              );
              resolve();
            }, 6000);

            img.onload = () => {
              window.clearTimeout(timer);
              setPsoriasisRows((prev) =>
                prev.map((r) =>
                  r.md5hash === cand.md5hash
                    ? { ...r, imageStatus: 'loaded', localImageUrl: cand.url }
                    : r
                )
              );
              resolve();
            };
            img.onerror = () => {
              window.clearTimeout(timer);
              setPsoriasisRows((prev) =>
                prev.map((r) =>
                  r.md5hash === cand.md5hash ? { ...r, imageStatus: 'failed' } : r
                )
              );
              resolve();
            };
            img.src = cand.url;
          })
      )
    );
  };

  const handleEnableSimulation = () => {
    const bundle = generateIllustrativeSimulation(psoriasisRows);
    if (psoriasisRows.length === 0) {
      setPsoriasisRows(bundle.rows);
      const toneCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
      const agreementMatrix = Array.from({ length: 6 }, () =>
        Array.from({ length: 6 }, () => 0)
      );
      let matches = 0;
      bundle.rows.forEach((r) => {
        const t = r.fitzpatrick_scale as 1 | 2 | 3 | 4 | 5 | 6;
        toneCounts[t]++;
        agreementMatrix[t - 1][r.fitzpatrick_centaur - 1]++;
        if (t === r.fitzpatrick_centaur) matches++;
      });
      setDatasetSummary({
        sourceName: 'Illustrative Synthetic Cohort (SIMULATED)',
        totalRows: bundle.rows.length,
        psoriasisRows: bundle.rows.length,
        excludedPustularRows: 0,
        excludedNonPsoriasisRows: 0,
        unlabelledPsoriasisRows: 0,
        duplicateHashCount: 0,
        hasPatientId: false,
        annotatorAgreementRate: matches / bundle.rows.length,
        annotatorComparedCount: bundle.rows.length,
        annotatorExactMatches: matches,
        agreementMatrix,
        toneCounts,
      });
    } else {
      setPsoriasisRows((prev) =>
        prev.map((r) =>
          bundle.images.has(r.md5hash)
            ? { ...r, imageStatus: 'loaded', localImageUrl: bundle.images.get(r.md5hash)?.dataUrl }
            : r
        )
      );
    }

    setImages(bundle.images);
    setMasks(bundle.masks);
    setProbMaps(bundle.probMaps);
    setIsSimulationMode(true);
    setSelectedMd5(bundle.rows[0]?.md5hash ?? null);
  };

  const handleResetSession = () => {
    setImages(new Map());
    setMasks(new Map());
    setProbMaps(new Map());
    setIsSimulationMode(false);
    setSelectedMd5(null);
    setDecisions(new Map());
    setHistory([]);
    try {
      sessionStorage.removeItem(HISTORY_STORAGE_KEY);
      sessionStorage.removeItem(DECISIONS_STORAGE_KEY);
    } catch {
      // ignore
    }
    void loadDefaultCsv();
  };

  // Run threshold analysis whenever masks, probMaps, or psoriasisRows update
  const analysis: AnalysisResults | null = useMemo(() => {
    return runThresholdAnalysis({
      psoriasisRows,
      masks,
      probMaps,
      seed: FIXED_SPLIT_SEED,
    });
  }, [psoriasisRows, masks, probMaps]);

  // Log evaluated cases into session case history
  useEffect(() => {
    if (!analysis) return;
    const now = new Date().toISOString();
    setHistory((prev) => {
      const byHash = new Map(prev.map((e) => [e.md5hash, e]));
      for (const c of analysis.allCases) {
        const flags: string[] = [];
        if (c.perToneMetrics.dice !== null && c.perToneMetrics.dice < 0.6) {
          flags.push('Low Dice');
        }
        if (c.perToneMetrics.emptyStatus !== 'valid') {
          flags.push(c.perToneMetrics.emptyStatus);
        }
        if (c.isSimulated) flags.push('SIMULATED');

        const existing = byHash.get(c.md5hash);
        byHash.set(c.md5hash, {
          id: existing?.id ?? `${c.md5hash}-${c.split}`,
          md5hash: c.md5hash,
          timestamp: existing?.timestamp ?? now,
          tone: c.tone,
          split: c.split,
          globalDice: c.globalMetrics.dice,
          perToneDice: c.perToneMetrics.dice,
          flags,
          decision: decisions.get(c.md5hash) ?? existing?.decision,
          isSimulated: c.isSimulated,
        });
      }
      return Array.from(byHash.values()).slice(0, 300);
    });
  }, [analysis, decisions]);

  const handleSubmitDecision = (decision: HumanReviewDecision) => {
    setDecisions((prev) => {
      const next = new Map(prev);
      next.set(decision.md5hash, decision);
      return next;
    });
    setHistory((prev) => {
      const idx = prev.findIndex((e) => e.md5hash === decision.md5hash);
      if (idx === -1) {
        return [
          {
            id: `${decision.md5hash}-${Date.now()}`,
            md5hash: decision.md5hash,
            timestamp: decision.timestamp,
            tone: -1,
            split: 'unassigned',
            globalDice: null,
            perToneDice: null,
            flags: [decision.reason],
            decision,
            isSimulated: isSimulationMode,
          },
          ...prev,
        ];
      }
      const copy = [...prev];
      copy[idx] = { ...copy[idx], decision };
      return copy;
    });
  };

  const handleExportReport = () => {
    const md = buildMarkdownReport({
      datasetSummary,
      psoriasisRows,
      analysis,
      masksCount: masks.size,
      probMapsCount: probMaps.size,
      decisions,
    });
    triggerTextDownload(md, 'fitzpatrick_fairness_report.md', 'text/markdown');
  };

  const navItems: Array<{ id: ScreenId; label: string; icon: React.ReactNode }> = [
    { id: 'inputs', label: 'Inputs & Dataset', icon: <Database className="w-4 h-4" /> },
    { id: 'analysis', label: 'Threshold Analysis', icon: <SlidersHorizontal className="w-4 h-4" /> },
    { id: 'viewer', label: 'Mask Viewer & AI', icon: <Eye className="w-4 h-4" /> },
    { id: 'dashboard', label: 'Research Dashboard', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'review', label: 'Review & History', icon: <ClipboardCheck className="w-4 h-4" /> },
    { id: 'tests', label: 'Validation Tests', icon: <FlaskConical className="w-4 h-4" /> },
    { id: 'about', label: 'About & Report', icon: <BookOpen className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-6 py-3.5 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveScreen('inputs')}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 text-left"
          >
            Fitzpatrick Fairness Review
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setActiveScreen('inputs')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeScreen === 'inputs' ? 'text-slate-900 underline underline-offset-4' : ''
              }`}
            >
              Inputs
            </button>
            <button
              type="button"
              onClick={() => setActiveScreen('analysis')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeScreen === 'analysis' ? 'text-slate-900 underline underline-offset-4' : ''
              }`}
            >
              Analysis
            </button>
            <button
              type="button"
              onClick={() => setActiveScreen('viewer')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeScreen === 'viewer' ? 'text-slate-900 underline underline-offset-4' : ''
              }`}
            >
              Mask Viewer
            </button>
            <button
              type="button"
              onClick={() => setActiveScreen('dashboard')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeScreen === 'dashboard' ? 'text-slate-900 underline underline-offset-4' : ''
              }`}
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => setActiveScreen('about')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeScreen === 'about' ? 'text-slate-900 underline underline-offset-4' : ''
              }`}
            >
              About
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleExportReport}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Export Report
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6 flex flex-col lg:flex-row gap-6">
        {/* Left Navigation Rail */}
        <aside className="lg:w-60 shrink-0 space-y-4">
          <nav className="bg-white border border-slate-200 rounded-lg p-2 space-y-1">
            {navItems.map((item) => {
              const active = activeScreen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveScreen(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Research Disclaimer & Context Card */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2 text-xs">
            <div className="font-semibold text-slate-900">Research Prototype Only</div>
            <p className="text-slate-600 leading-relaxed">
              Not a diagnostic tool. Never outputs diagnosis, severity, or treatment advice.
            </p>
            <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 space-y-0.5">
              <div>Usama Yasin · MSCS Fa26-mscs-006</div>
              <div>arXiv:2510.06655 Audit</div>
              <div>
                State:{' '}
                <span className="font-mono text-slate-700">
                  {masks.size === 0
                    ? 'Masks pending'
                    : isSimulationMode
                    ? 'SIMULATED'
                    : `${masks.size} real masks`}
                </span>
              </div>
            </div>
          </div>
        </aside>

        {/* Active Viewport */}
        <main className="flex-1 min-w-0">
          {activeScreen === 'inputs' && (
            <InputsScreen
              datasetSummary={datasetSummary}
              psoriasisRows={psoriasisRows}
              images={images}
              masks={masks}
              probMaps={probMaps}
              issues={issues}
              isSimulationMode={isSimulationMode}
              csvLoading={csvLoading}
              csvError={csvError}
              onLoadDefaultCsv={() => void loadDefaultCsv()}
              onLoadCsvUrl={(u) => void handleLoadCsvUrl(u)}
              onUploadCsvFile={(f) => void handleUploadCsvFile(f)}
              onUploadImages={(fl) => void handleUploadImages(fl)}
              onUploadMasks={(fl) => void handleUploadMasks(fl)}
              onUploadProbMaps={(fl) => void handleUploadProbMaps(fl)}
              onFetchSampleExternalImages={(n) => void handleFetchSampleExternalImages(n)}
              onEnableSimulation={handleEnableSimulation}
              onResetSession={handleResetSession}
              onDismissIssue={(id) =>
                setIssues((prev) => prev.filter((item) => item.id !== id))
              }
            />
          )}

          {activeScreen === 'analysis' && (
            <AnalysisResultsScreen
              analysis={analysis}
              onInspectCase={(md5) => {
                setSelectedMd5(md5);
                setActiveScreen('viewer');
              }}
            />
          )}

          {activeScreen === 'viewer' && (
            <MaskViewerPanel
              selectedMd5={selectedMd5}
              onSelectMd5={setSelectedMd5}
              psoriasisRows={psoriasisRows}
              images={images}
              masks={masks}
              probMaps={probMaps}
              analysis={analysis}
            />
          )}

          {activeScreen === 'dashboard' && (
            <DashboardScreen
              datasetSummary={datasetSummary}
              psoriasisRows={psoriasisRows}
              masks={masks}
              analysis={analysis}
            />
          )}

          {activeScreen === 'review' && (
            <ReviewAndHistoryScreen
              psoriasisRows={psoriasisRows}
              analysis={analysis}
              decisions={decisions}
              history={history}
              onSubmitDecision={handleSubmitDecision}
              onInspectCase={(md5) => {
                setSelectedMd5(md5);
                setActiveScreen('viewer');
              }}
            />
          )}

          {(activeScreen === 'tests' || activeScreen === 'about') && (
            <TestsAndAboutScreen
              mode={activeScreen}
              datasetSummary={datasetSummary}
              psoriasisRows={psoriasisRows}
              analysis={analysis}
              masksCount={masks.size}
              probMapsCount={probMaps.size}
              decisions={decisions}
            />
          )}
        </main>
      </div>
    </div>
  );
}
