import {
  AnalysisResults,
  DatasetRow,
  EvaluatedCasePair,
  FITZPATRICK_TONES,
  FIXED_SPLIT_SEED,
  FitzpatrickTone,
  GroupSummaryStats,
  LoadedMask,
  LoadedProbMap,
  MIN_VALID_GROUP_N,
  THRESHOLD_GRID,
  TONE_ROMAN,
  ThresholdSweepPoint,
} from '../types/fairness';
import { computeCaseMetrics, computeQuickDice } from './segmentation';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function summarizeNumbers(values: number[]): {
  mean: number | null;
  median: number | null;
  sd: number | null;
} {
  if (values.length === 0) {
    return { mean: null, median: null, sd: null };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0
      ? (sorted[mid - 1] + sorted[mid]) / 2
      : sorted[mid];
  const variance =
    values.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / values.length;
  const sd = Math.sqrt(variance);
  return { mean, median, sd };
}

export interface EvaluableItem {
  row: DatasetRow;
  tone: FitzpatrickTone;
  mask: LoadedMask;
  prob: LoadedProbMap;
}

export function assignDeterministicSplits(
  items: EvaluableItem[],
  seed: number = FIXED_SPLIT_SEED
): Map<string, 'tuning' | 'test'> {
  const assignments = new Map<string, 'tuning' | 'test'>();
  const rng = mulberry32(seed);

  // Stratify by Fitzpatrick tone so both tuning and held-out test splits receive cases per tone
  for (const tone of FITZPATRICK_TONES) {
    const group = items
      .filter((it) => it.tone === tone)
      .sort((a, b) => a.row.md5hash.localeCompare(b.row.md5hash));

    // Deterministic Fisher-Yates shuffle
    for (let i = group.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = group[i];
      group[i] = group[j];
      group[j] = tmp;
    }

    if (group.length === 1) {
      assignments.set(group[0].row.md5hash, 'test');
      continue;
    }

    const tuningCount = Math.floor(group.length / 2);
    for (let i = 0; i < group.length; i++) {
      assignments.set(group[i].row.md5hash, i < tuningCount ? 'tuning' : 'test');
    }
  }

  return assignments;
}

export function runThresholdAnalysis(params: {
  psoriasisRows: DatasetRow[];
  masks: Map<string, LoadedMask>;
  probMaps: Map<string, LoadedProbMap>;
  seed?: number;
}): AnalysisResults | null {
  const { psoriasisRows, masks, probMaps, seed = FIXED_SPLIT_SEED } = params;

  const seen = new Set<string>();
  const evaluable: EvaluableItem[] = [];

  for (const row of psoriasisRows) {
    if (row.isUnlabelled || row.fitzpatrick_scale < 1 || row.fitzpatrick_scale > 6) {
      continue;
    }
    if (seen.has(row.md5hash)) continue;
    const mask = masks.get(row.md5hash);
    const prob = probMaps.get(row.md5hash);
    if (!mask || !prob) continue;
    if (mask.width !== prob.width || mask.height !== prob.height) continue;

    seen.add(row.md5hash);
    evaluable.push({
      row,
      tone: row.fitzpatrick_scale as FitzpatrickTone,
      mask,
      prob,
    });
  }

  if (evaluable.length === 0) {
    return null;
  }

  const splitMap = assignDeterministicSplits(evaluable, seed);
  const tuningItems = evaluable.filter((it) => splitMap.get(it.row.md5hash) === 'tuning');
  const testItems = evaluable.filter((it) => splitMap.get(it.row.md5hash) === 'test');

  // If a tiny user upload only has 1 case total, fallback tuning to testItems so sweep works gracefully
  const sweepSource = tuningItems.length > 0 ? tuningItems : testItems;

  const sweepCurve: ThresholdSweepPoint[] = [];
  let bestGlobalThreshold = 0.5;
  let bestGlobalMean = -1;

  const bestToneThreshold: Record<FitzpatrickTone, number | null> = {
    1: null,
    2: null,
    3: null,
    4: null,
    5: null,
    6: null,
  };
  const bestToneMean: Record<FitzpatrickTone, number> = {
    1: -1,
    2: -1,
    3: -1,
    4: -1,
    5: -1,
    6: -1,
  };

  for (const threshold of THRESHOLD_GRID) {
    const allDice: number[] = [];
    const toneDice: Record<FitzpatrickTone, number[]> = {
      1: [],
      2: [],
      3: [],
      4: [],
      5: [],
      6: [],
    };

    for (const item of sweepSource) {
      const quick = computeQuickDice(item.mask, item.prob, threshold);
      if (quick.dice !== null) {
        allDice.push(quick.dice);
        toneDice[item.tone].push(quick.dice);
      }
    }

    const globalMeanDice =
      allDice.length > 0
        ? allDice.reduce((a, b) => a + b, 0) / allDice.length
        : null;

    if (globalMeanDice !== null && globalMeanDice > bestGlobalMean) {
      bestGlobalMean = globalMeanDice;
      bestGlobalThreshold = threshold;
    }

    const perToneMeanDice: Record<FitzpatrickTone, number | null> = {
      1: null,
      2: null,
      3: null,
      4: null,
      5: null,
      6: null,
    };

    for (const tone of FITZPATRICK_TONES) {
      const vals = toneDice[tone];
      if (vals.length > 0) {
        const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
        perToneMeanDice[tone] = mean;
        if (mean > bestToneMean[tone]) {
          bestToneMean[tone] = mean;
          bestToneThreshold[tone] = threshold;
        }
      }
    }

    sweepCurve.push({
      threshold,
      globalMeanDice,
      perToneMeanDice,
    });
  }

  // Evaluate both strategies on held-out test split (and also store tuning cases for history)
  const allCases: EvaluatedCasePair[] = [];
  const testCases: EvaluatedCasePair[] = [];

  for (const item of evaluable) {
    const split = splitMap.get(item.row.md5hash) ?? 'test';
    const toneThresh = bestToneThreshold[item.tone] ?? bestGlobalThreshold;

    const globalMetrics = computeCaseMetrics({
      md5hash: item.row.md5hash,
      tone: item.tone,
      centaurTone: item.row.fitzpatrick_centaur,
      qc: item.row.qc,
      split,
      mask: item.mask,
      prob: item.prob,
      threshold: bestGlobalThreshold,
    });

    const perToneMetrics = computeCaseMetrics({
      md5hash: item.row.md5hash,
      tone: item.tone,
      centaurTone: item.row.fitzpatrick_centaur,
      qc: item.row.qc,
      split,
      mask: item.mask,
      prob: item.prob,
      threshold: toneThresh,
    });

    const pair: EvaluatedCasePair = {
      md5hash: item.row.md5hash,
      tone: item.tone,
      centaurTone: item.row.fitzpatrick_centaur,
      qc: item.row.qc,
      split,
      globalMetrics,
      perToneMetrics,
      isSimulated: item.mask.isSimulated || item.prob.isSimulated,
    };

    allCases.push(pair);
    if (split === 'test') {
      testCases.push(pair);
    }
  }

  let bothEmptyExcludedTotal = 0;
  let singleEmptyZeroTotal = 0;

  const groupStats: GroupSummaryStats[] = FITZPATRICK_TONES.map((tone) => {
    const groupCases = testCases.filter((c) => c.tone === tone);
    const globalDiceValues: number[] = [];
    const globalIouValues: number[] = [];
    const perToneDiceValues: number[] = [];
    const perToneIouValues: number[] = [];

    let excludedEmptyCount = 0;
    let singleEmptyZeroCount = 0;

    for (const c of groupCases) {
      if (
        c.globalMetrics.emptyStatus === 'both_empty_excluded' &&
        c.perToneMetrics.emptyStatus === 'both_empty_excluded'
      ) {
        excludedEmptyCount++;
        bothEmptyExcludedTotal++;
      }
      if (
        c.globalMetrics.emptyStatus === 'single_empty_zero' ||
        c.perToneMetrics.emptyStatus === 'single_empty_zero'
      ) {
        singleEmptyZeroCount++;
        singleEmptyZeroTotal++;
      }

      if (c.globalMetrics.dice !== null && c.globalMetrics.iou !== null) {
        globalDiceValues.push(c.globalMetrics.dice);
        globalIouValues.push(c.globalMetrics.iou);
      }
      if (c.perToneMetrics.dice !== null && c.perToneMetrics.iou !== null) {
        perToneDiceValues.push(c.perToneMetrics.dice);
        perToneIouValues.push(c.perToneMetrics.iou);
      }
    }

    const gDice = summarizeNumbers(globalDiceValues);
    const gIou = summarizeNumbers(globalIouValues);
    const pDice = summarizeNumbers(perToneDiceValues);
    const pIou = summarizeNumbers(perToneIouValues);

    const n = globalDiceValues.length;
    const diceDelta =
      pDice.mean !== null && gDice.mean !== null ? pDice.mean - gDice.mean : null;

    return {
      tone,
      roman: TONE_ROMAN[tone],
      n,
      excludedEmptyCount,
      singleEmptyZeroCount,
      validForComparison: n >= MIN_VALID_GROUP_N,
      globalDiceMean: gDice.mean,
      globalDiceMedian: gDice.median,
      globalDiceSd: gDice.sd,
      globalIouMean: gIou.mean,
      globalDiceValues,
      globalIouValues,
      perToneThreshold: bestToneThreshold[tone],
      perToneDiceMean: pDice.mean,
      perToneDiceMedian: pDice.median,
      perToneDiceSd: pDice.sd,
      perToneIouMean: pIou.mean,
      perToneDiceValues,
      perToneIouValues,
      diceDelta,
    };
  });

  const gMeansAll = groupStats
    .map((g) => g.globalDiceMean)
    .filter((v): v is number => v !== null);
  const pMeansAll = groupStats
    .map((g) => g.perToneDiceMean)
    .filter((v): v is number => v !== null);

  const gMeansValid = groupStats
    .filter((g) => g.validForComparison)
    .map((g) => g.globalDiceMean)
    .filter((v): v is number => v !== null);
  const pMeansValid = groupStats
    .filter((g) => g.validForComparison)
    .map((g) => g.perToneDiceMean)
    .filter((v): v is number => v !== null);

  const subgroupGapGlobal =
    gMeansAll.length >= 2 ? Math.max(...gMeansAll) - Math.min(...gMeansAll) : null;
  const subgroupGapPerTone =
    pMeansAll.length >= 2 ? Math.max(...pMeansAll) - Math.min(...pMeansAll) : null;

  const validSubgroupGapGlobal =
    gMeansValid.length >= 2
      ? Math.max(...gMeansValid) - Math.min(...gMeansValid)
      : null;
  const validSubgroupGapPerTone =
    pMeansValid.length >= 2
      ? Math.max(...pMeansValid) - Math.min(...pMeansValid)
      : null;

  const isSimulated = allCases.some((c) => c.isSimulated);

  return {
    seed,
    tuningCount: tuningItems.length,
    testCount: testItems.length,
    globalThreshold: bestGlobalThreshold,
    perToneThresholds: bestToneThreshold,
    sweepCurve,
    groupStats,
    subgroupGapGlobal,
    subgroupGapPerTone,
    validSubgroupGapGlobal,
    validSubgroupGapPerTone,
    testCases,
    allCases,
    bothEmptyExcludedTotal,
    singleEmptyZeroTotal,
    isSimulated,
  };
}
