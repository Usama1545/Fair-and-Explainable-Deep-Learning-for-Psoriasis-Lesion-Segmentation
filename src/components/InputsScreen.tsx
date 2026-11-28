import React, { useMemo, useRef, useState } from 'react';
import {
  DatasetRow,
  DatasetSummary,
  LoadedImageAsset,
  LoadedMask,
  LoadedProbMap,
  TONE_ROMAN,
  ValidationIssue,
} from '../types/fairness';
import { DEFAULT_GITHUB_BLOB_URL, toRawGitHubUrl } from '../lib/csv';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  DownloadCloud,
  FileWarning,
  FlaskConical,
  Image as ImageIcon,
  RotateCcw,
  Upload,
} from 'lucide-react';

interface InputsScreenProps {
  datasetSummary: DatasetSummary | null;
  psoriasisRows: DatasetRow[];
  images: Map<string, LoadedImageAsset>;
  masks: Map<string, LoadedMask>;
  probMaps: Map<string, LoadedProbMap>;
  issues: ValidationIssue[];
  isSimulationMode: boolean;
  csvLoading: boolean;
  csvError: string | null;
  onLoadDefaultCsv: () => void;
  onLoadCsvUrl: (url: string) => void;
  onUploadCsvFile: (file: File) => void;
  onUploadImages: (files: FileList) => void;
  onUploadMasks: (files: FileList) => void;
  onUploadProbMaps: (files: FileList) => void;
  onFetchSampleExternalImages: (limit: number) => void;
  onEnableSimulation: () => void;
  onResetSession: () => void;
  onDismissIssue: (id: string) => void;
}

export const InputsScreen: React.FC<InputsScreenProps> = ({
  datasetSummary,
  psoriasisRows,
  images,
  masks,
  probMaps,
  issues,
  isSimulationMode,
  csvLoading,
  csvError,
  onLoadDefaultCsv,
  onLoadCsvUrl,
  onUploadCsvFile,
  onUploadImages,
  onUploadMasks,
  onUploadProbMaps,
  onFetchSampleExternalImages,
  onEnableSimulation,
  onResetSession,
  onDismissIssue,
}) => {
  const [customUrl, setCustomUrl] = useState(DEFAULT_GITHUB_BLOB_URL);
  const [rowSearch, setRowSearch] = useState('');
  const [rowStatusFilter, setRowStatusFilter] = useState<'all' | 'missing_mask' | 'unlabelled'>('all');

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const maskInputRef = useRef<HTMLInputElement | null>(null);
  const probInputRef = useRef<HTMLInputElement | null>(null);

  const missingMaskRows = useMemo(
    () => psoriasisRows.filter((r) => !masks.has(r.md5hash)),
    [psoriasisRows, masks]
  );

  const unlabelledRows = useMemo(
    () => psoriasisRows.filter((r) => r.isUnlabelled),
    [psoriasisRows]
  );

  const filteredRows = useMemo(() => {
    return psoriasisRows
      .filter((r) => {
        if (rowStatusFilter === 'missing_mask' && masks.has(r.md5hash)) return false;
        if (rowStatusFilter === 'unlabelled' && !r.isUnlabelled) return false;
        if (
          rowSearch.trim() &&
          !r.md5hash.toLowerCase().includes(rowSearch.trim().toLowerCase())
        ) {
          return false;
        }
        return true;
      })
      .slice(0, 100);
  }, [psoriasisRows, masks, rowStatusFilter, rowSearch]);

  const masksPending = masks.size === 0;

  return (
    <div className="space-y-6">
      {/* Top Banner: Simulation / Masks Pending / Reset */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              Dataset & Segmentation Asset Ingestion
            </h2>
            <span className="text-xs font-mono text-slate-500">
              · {masksPending ? 'Masks pending' : `${masks.size} masks loaded`}
              {isSimulationMode ? ' · ILLUSTRATIVE SIMULATION ACTIVE' : ''}
            </span>
          </div>
          <p className="text-xs text-slate-600 max-w-3xl">
            Load <span className="font-mono">fitzpatrick17k.csv</span> (or upload a custom CSV), fallback lesion images, PNG ground-truth masks, and PNG/<span className="font-mono">.npy</span> model probability maps matched by <span className="font-mono">md5hash</span>. No patient names or personal identifiers are collected.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onEnableSimulation}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FlaskConical className="w-3.5 h-3.5 text-amber-600" />
            {isSimulationMode ? 'Regenerate Simulation' : 'Enable Illustrative Simulation'}
          </button>
          <button
            type="button"
            onClick={onResetSession}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Session
          </button>
        </div>
      </div>

      {/* Masks Pending Alert */}
      {masksPending && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <FileWarning className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 space-y-1">
              <div className="font-semibold text-sm">
                Masks pending — Dice and IoU will not be fabricated
              </div>
              <p>
                The <span className="font-mono">fitzpatrick17k.csv</span> dataset contains metadata and atlas URLs only, without pixel-level segmentation masks. Upload matching PNG masks and model probability maps below to compute real metrics, or explicitly activate Illustrative Simulation mode (all simulated values will be tagged <span className="font-mono">SIMULATED</span>).
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 4 Input Cards: CSV + Images + Masks + Probability Maps */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* 1. CSV Ingestion */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-blue-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                1. Fitzpatrick17k Metadata CSV
              </h3>
            </div>
            {datasetSummary && (
              <span className="text-xs font-mono text-emerald-700 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {datasetSummary.psoriasisRows} psoriasis rows
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={csvLoading}
              onClick={onLoadDefaultCsv}
              className="px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {csvLoading ? 'Loading CSV...' : 'Load Default GitHub CSV'}
            </button>
            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Local CSV
            </button>
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadCsvFile(file);
                e.target.value = '';
              }}
            />
          </div>

          <div className="flex gap-2">
            <input
              type="url"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="GitHub blob/raw CSV URL"
              className="flex-1 text-xs font-mono border border-slate-200 rounded-md px-2.5 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="button"
              disabled={csvLoading}
              onClick={() => onLoadCsvUrl(toRawGitHubUrl(customUrl))}
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Fetch URL
            </button>
          </div>

          {csvError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-md flex items-center justify-between gap-2 text-xs text-rose-800">
              <span>{csvError}</span>
              <button
                type="button"
                onClick={onLoadDefaultCsv}
                className="font-semibold underline whitespace-nowrap shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          <p className="text-[11px] text-slate-500">
            Filters rows where <span className="font-mono">label === &quot;psoriasis&quot;</span>. Automatically excludes <span className="font-mono">&quot;pustular psoriasis&quot;</span> and rejects <span className="font-mono">student_drift_dataset_6000.csv</span>.
          </p>
        </div>

        {/* 2. Fallback Skin Images */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-slate-700" />
              <h3 className="text-sm font-semibold text-slate-900">
                2. Lesion Images (Atlas URLs or Fallback Upload)
              </h3>
            </div>
            <span className="text-xs font-mono text-slate-600 tabular-nums">
              {images.size} uploaded · {psoriasisRows.filter((r) => r.imageStatus === 'loaded').length} loaded
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => imgInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Images (&lt;md5hash&gt;.jpg/png)
            </button>
            <button
              type="button"
              disabled={psoriasisRows.length === 0}
              onClick={() => onFetchSampleExternalImages(24)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <DownloadCloud className="w-3.5 h-3.5" />
              Probe First 24 Atlas URLs
            </button>
            <input
              ref={imgInputRef}
              type="file"
              multiple
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) onUploadImages(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          <p className="text-[11px] text-slate-500">
            External dermatology atlas links may be moved or blocked by CORS. Upload local images named by <span className="font-mono">md5hash</span> as a fallback; non-image files are rejected.
          </p>
        </div>

        {/* 3. Ground-Truth PNG Masks */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              3. Ground-Truth Segmentation Masks (PNG)
            </h3>
            <span className="text-xs font-mono text-slate-700 tabular-nums">
              {masks.size > 0 ? `${masks.size} uploaded` : 'Masks pending'}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => maskInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload PNG Masks (&lt;md5hash&gt;.png)
            </button>
            <input
              ref={maskInputRef}
              type="file"
              multiple
              accept="image/png,image/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) onUploadMasks(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
          <p className="text-[11px] text-slate-500">
            Accepts binary/grayscale PNG masks named <span className="font-mono">&lt;md5hash&gt;.png</span> (or <span className="font-mono">_mask.png</span>). Dimensions must match the corresponding probability map exactly.
          </p>
        </div>

        {/* 4. Model Probability Maps */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              4. Imported Model Probability Maps (PNG or .npy)
            </h3>
            <span className="text-xs font-mono text-slate-700 tabular-nums">
              {probMaps.size} uploaded
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => probInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Probability Maps (.png / .npy)
            </button>
            <input
              ref={probInputRef}
              type="file"
              multiple
              accept=".png,.npy,image/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) onUploadProbMaps(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
          <p className="text-[11px] text-slate-500">
            Imported as documented predictions (prototype does not train U-Net/ResU-Net/SETR-small). Supports grayscale PNG (0–255) or 2D NumPy <span className="font-mono">.npy</span> float32/float64/uint8 arrays.
          </p>
        </div>
      </div>

      {/* Validation Issues & Warnings List (Never dropped silently) */}
      {issues.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Validation Flags & Missing-Data Log ({issues.length})
            </h3>
            <span className="text-xs text-slate-500">
              Duplicate hashes, missing tones (-1), dimension mismatches, and missing patient_id
            </span>
          </div>
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-md">
            {issues.slice(0, 120).map((issue) => (
              <div
                key={issue.id}
                className={`px-3 py-2 text-xs flex items-start justify-between gap-3 ${
                  issue.severity === 'error' ? 'bg-rose-50/60 text-rose-900' : 'bg-amber-50/40 text-amber-900'
                }`}
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-mono font-semibold uppercase mr-2">
                      [{issue.category}]
                    </span>
                    <span>{issue.message}</span>
                  </div>
                </div>
                {issue.recoverable && (
                  <button
                    type="button"
                    onClick={() => onDismissIssue(issue.id)}
                    className="text-[11px] underline shrink-0"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Visible Missing Masks & Cohort Browser */}
      {psoriasisRows.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Psoriasis Cohort Status Table
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Missing masks ({missingMaskRows.length}) and missing tone labels ({unlabelledRows.length}) are explicitly listed; showing up to 100 rows.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                {(
                  [
                    ['all', `All (${psoriasisRows.length})`],
                    ['missing_mask', `Missing Mask (${missingMaskRows.length})`],
                    ['unlabelled', `Unlabelled -1 (${unlabelledRows.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setRowStatusFilter(key)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      rowStatusFilter === key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={rowSearch}
                onChange={(e) => setRowSearch(e.target.value)}
                placeholder="Filter by md5hash..."
                className="text-xs font-mono border border-slate-200 rounded-md px-2.5 py-1.5 w-44 text-slate-800"
              />
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-md">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2 px-3 font-medium">md5hash</th>
                  <th className="py-2 px-3 font-medium">Tone (Scale)</th>
                  <th className="py-2 px-3 font-medium">Centaur</th>
                  <th className="py-2 px-3 font-medium">QC</th>
                  <th className="py-2 px-3 font-medium">Image Status</th>
                  <th className="py-2 px-3 font-medium">Mask</th>
                  <th className="py-2 px-3 font-medium">Prob Map</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {filteredRows.map((row) => {
                  const hasMask = masks.has(row.md5hash);
                  const hasProb = probMaps.has(row.md5hash);
                  const toneLabel =
                    row.fitzpatrick_scale >= 1 && row.fitzpatrick_scale <= 6
                      ? `Type ${TONE_ROMAN[row.fitzpatrick_scale as 1 | 2 | 3 | 4 | 5 | 6]}`
                      : 'Unlabelled (-1)';
                  const centaurLabel =
                    row.fitzpatrick_centaur >= 1 && row.fitzpatrick_centaur <= 6
                      ? `Type ${TONE_ROMAN[row.fitzpatrick_centaur as 1 | 2 | 3 | 4 | 5 | 6]}`
                      : '—';
                  return (
                    <tr key={`${row.md5hash}-${row.rowIndex}`} className="hover:bg-slate-50">
                      <td className="py-2 px-3 text-slate-900">
                        {row.md5hash}
                        {row.isDuplicate && (
                          <span className="ml-2 text-rose-700 font-semibold">[DUP]</span>
                        )}
                      </td>
                      <td
                        className={`py-2 px-3 ${
                          row.isUnlabelled ? 'text-amber-700 font-semibold' : 'text-slate-700'
                        }`}
                      >
                        {toneLabel}
                      </td>
                      <td className="py-2 px-3 text-slate-600">{centaurLabel}</td>
                      <td className="py-2 px-3 text-slate-600 font-sans">
                        {row.qc || '—'}
                      </td>
                      <td className="py-2 px-3">
                        <span
                          className={
                            row.imageStatus === 'loaded'
                              ? 'text-emerald-700'
                              : row.imageStatus === 'failed'
                              ? 'text-rose-700'
                              : 'text-slate-500'
                          }
                        >
                          {row.imageStatus}
                        </span>
                      </td>
                      <td className="py-2 px-3">
                        <span className={hasMask ? 'text-emerald-700' : 'text-amber-700'}>
                          {hasMask ? 'loaded' : 'Masks pending'}
                        </span>
                      </td>
                      <td className="py-2 px-3">
                        <span className={hasProb ? 'text-emerald-700' : 'text-slate-400'}>
                          {hasProb ? 'loaded' : 'missing'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
