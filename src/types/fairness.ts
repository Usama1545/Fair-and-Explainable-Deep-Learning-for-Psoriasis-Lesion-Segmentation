export type FitzpatrickTone = 1 | 2 | 3 | 4 | 5 | 6;

export const FITZPATRICK_TONES: FitzpatrickTone[] = [1, 2, 3, 4, 5, 6];

export const TONE_ROMAN: Record<FitzpatrickTone, string> = {
  1: 'I',
  2: 'II',
  3: 'III',
  4: 'IV',
  5: 'V',
  6: 'VI',
};

export const TONE_SWATCH: Record<FitzpatrickTone, string> = {
  1: '#F6DFCE',
  2: '#ECC5A8',
  3: '#D5A17C',
  4: '#AF7751',
  5: '#7B4E33',
  6: '#472B1C',
};

export const FIXED_SPLIT_SEED = 202510;
export const MIN_VALID_GROUP_N = 30;
export const THRESHOLD_GRID: number[] = Array.from({ length: 19 }, (_, i) =>
  Number(((i + 1) * 0.05).toFixed(2))
);

export type ImageFetchStatus = 'not_fetched' | 'loading' | 'loaded' | 'failed';

export interface DatasetRow {
  rowIndex: number;
  md5hash: string;
  fitzpatrick_scale: number; // 1..6 or -1 if unlabelled
  fitzpatrick_centaur: number; // 1..6 or -1
  label: string;
  nine_partition_label: string;
  three_partition_label: string;
  qc: string;
  url: string;
  url_alphanum: string;
  patient_id?: string;
  isDuplicate: boolean;
  isUnlabelled: boolean;
  isPustularExcluded: boolean;
  isPsoriasisCohort: boolean;
  imageStatus: ImageFetchStatus;
  localImageUrl?: string;
  imageError?: string;
}

export interface DatasetSummary {
  sourceName: string;
  totalRows: number;
  psoriasisRows: number;
  excludedPustularRows: number;
  excludedNonPsoriasisRows: number;
  unlabelledPsoriasisRows: number;
  duplicateHashCount: number;
  hasPatientId: boolean;
  annotatorAgreementRate: number | null;
  annotatorComparedCount: number;
  annotatorExactMatches: number;
  agreementMatrix: number[][]; // 6x6 [scale 1..6][centaur 1..6]
  toneCounts: Record<FitzpatrickTone, number>;
}

export interface LoadedImageAsset {
  md5hash: string;
  filename: string;
  width: number;
  height: number;
  dataUrl: string;
  isSimulated: boolean;
}

export interface LoadedMask {
  md5hash: string;
  filename: string;
  width: number;
  height: number;
  binary: Uint8Array; // 0 or 1
  pixelCount: number;
  isSimulated: boolean;
}

export interface LoadedProbMap {
  md5hash: string;
  filename: string;
  width: number;
  height: number;
  probs: Float32Array; // 0.0 .. 1.0
  sourceType: 'png' | 'npy' | 'simulated';
  isSimulated: boolean;
}

export interface ValidationIssue {
  id: string;
  severity: 'error' | 'warning';
  category:
    | 'dimension_mismatch'
    | 'duplicate_md5'
    | 'missing_mask'
    | 'missing_tone'
    | 'invalid_file'
    | 'missing_patient_id'
    | 'prohibited_dataset';
  md5hash?: string;
  filename?: string;
  message: string;
  recoverable: boolean;
}

export interface BoundingBoxRegion {
  type: 'FP' | 'FN';
  x: number;
  y: number;
  w: number;
  h: number;
  areaPixels: number;
  areaPct: number;
  locationLabel: string;
}

export type EmptyMaskStatus = 'valid' | 'both_empty_excluded' | 'single_empty_zero';

export interface CaseMetrics {
  md5hash: string;
  tone: FitzpatrickTone;
  centaurTone: number;
  qc: string;
  split: 'tuning' | 'test';
  thresholdUsed: number;
  dice: number | null;
  iou: number | null;
  emptyStatus: EmptyMaskStatus;
  tpPixels: number;
  fpPixels: number;
  fnPixels: number;
  gtPixels: number;
  predPixels: number;
  tpPct: number;
  fpPct: number;
  fnPct: number;
  fpRegions: BoundingBoxRegion[];
  fnRegions: BoundingBoxRegion[];
  boundarySummary: string;
  isSimulated: boolean;
}

export interface ThresholdSweepPoint {
  threshold: number;
  globalMeanDice: number | null;
  perToneMeanDice: Record<FitzpatrickTone, number | null>;
}

export interface GroupSummaryStats {
  tone: FitzpatrickTone;
  roman: string;
  n: number;
  excludedEmptyCount: number;
  singleEmptyZeroCount: number;
  validForComparison: boolean;
  globalDiceMean: number | null;
  globalDiceMedian: number | null;
  globalDiceSd: number | null;
  globalIouMean: number | null;
  globalDiceValues: number[];
  globalIouValues: number[];
  perToneThreshold: number | null;
  perToneDiceMean: number | null;
  perToneDiceMedian: number | null;
  perToneDiceSd: number | null;
  perToneIouMean: number | null;
  perToneDiceValues: number[];
  perToneIouValues: number[];
  diceDelta: number | null;
}

export interface EvaluatedCasePair {
  md5hash: string;
  tone: FitzpatrickTone;
  centaurTone: number;
  qc: string;
  split: 'tuning' | 'test';
  globalMetrics: CaseMetrics;
  perToneMetrics: CaseMetrics;
  isSimulated: boolean;
}

export interface AnalysisResults {
  seed: number;
  tuningCount: number;
  testCount: number;
  globalThreshold: number;
  perToneThresholds: Record<FitzpatrickTone, number | null>;
  sweepCurve: ThresholdSweepPoint[];
  groupStats: GroupSummaryStats[];
  subgroupGapGlobal: number | null;
  subgroupGapPerTone: number | null;
  validSubgroupGapGlobal: number | null;
  validSubgroupGapPerTone: number | null;
  testCases: EvaluatedCasePair[];
  allCases: EvaluatedCasePair[];
  bothEmptyExcludedTotal: number;
  singleEmptyZeroTotal: number;
  isSimulated: boolean;
}

export interface HumanReviewDecision {
  md5hash: string;
  action: 'accepted' | 'overridden';
  reason: string;
  note: string;
  timestamp: string;
  isGroundTruth: false;
}

export interface CaseHistoryEntry {
  id: string;
  md5hash: string;
  timestamp: string;
  tone: number;
  split: 'tuning' | 'test' | 'unassigned';
  globalDice: number | null;
  perToneDice: number | null;
  flags: string[];
  decision?: HumanReviewDecision;
  isSimulated: boolean;
}

export interface TestRecord {
  id: string;
  name: string;
  category: 'normal' | 'hard' | 'missing' | 'known_incorrect' | 'boundary' | 'validation';
  description: string;
  inputSummary: string;
  expectedOutput: string;
  observedOutput: string;
  passed: boolean;
  durationMs: number;
}
