import { LoadedMask, LoadedProbMap, TestRecord } from '../types/fairness';
import { parseFitzpatrickCsv } from './csv';
import { DimensionMismatchError, assertDimensionsMatch, computeCaseMetrics } from './segmentation';

function makeRectMask(
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): Uint8Array {
  const arr = new Uint8Array(w * h);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (x >= 0 && x < w && y >= 0 && y < h) {
        arr[y * w + x] = 1;
      }
    }
  }
  return arr;
}

function makeMaskObj(md5hash: string, w: number, h: number, binary: Uint8Array): LoadedMask {
  let pixelCount = 0;
  for (let i = 0; i < binary.length; i++) pixelCount += binary[i];
  return {
    md5hash,
    filename: `${md5hash}.png`,
    width: w,
    height: h,
    binary,
    pixelCount,
    isSimulated: false,
  };
}

function makeProbObj(md5hash: string, w: number, h: number, probs: Float32Array): LoadedProbMap {
  return {
    md5hash,
    filename: `${md5hash}.npy`,
    width: w,
    height: h,
    probs,
    sourceType: 'npy',
    isSimulated: false,
  };
}

export function runAllLiveTests(): TestRecord[] {
  const results: TestRecord[] = [];

  // TST-01: Normal input (exact analytical overlap on 32x32 grid)
  {
    const t0 = performance.now();
    // GT: 10x10 square (100 px) at [8..18, 8..18]
    // Pred >= 0.5: 10x10 square shifted right by 2 px [10..20, 8..18] -> overlap 8x10 = 80 px
    // Dice = 2*80 / (100+100) = 0.8000, IoU = 80 / 120 = 0.6667
    const gt = makeRectMask(32, 32, 8, 8, 18, 18);
    const probs = new Float32Array(32 * 32);
    const predRect = makeRectMask(32, 32, 10, 8, 20, 18);
    for (let i = 0; i < probs.length; i++) probs[i] = predRect[i] ? 0.85 : 0.1;

    const m = computeCaseMetrics({
      md5hash: 'tst01_normal',
      tone: 2,
      centaurTone: 2,
      qc: '1 Diagnostic',
      split: 'test',
      mask: makeMaskObj('tst01_normal', 32, 32, gt),
      prob: makeProbObj('tst01_normal', 32, 32, probs),
      threshold: 0.5,
    });

    const passed =
      m.emptyStatus === 'valid' &&
      m.dice !== null &&
      Math.abs(m.dice - 0.8) < 1e-6 &&
      m.iou !== null &&
      Math.abs(m.iou - 80 / 120) < 1e-6;

    results.push({
      id: 'TST-01',
      name: 'Normal Psoriasis Overlap',
      category: 'normal',
      description: 'Typical psoriasis case with 32x32 mask and probability map (80 px overlap out of 100 px each).',
      inputSummary: 'GT [8..18, 8..18], Prob=0.85 on [10..20, 8..18], t=0.50',
      expectedOutput: 'Dice = 0.8000, IoU = 0.6667, status = valid',
      observedOutput: `Dice = ${m.dice?.toFixed(4)}, IoU = ${m.iou?.toFixed(4)}, status = ${m.emptyStatus}`,
      passed,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // TST-02: Hard example (thin irregular ring boundary & low contrast probabilities)
  {
    const t0 = performance.now();
    const w = 48;
    const h = 48;
    const gt = new Uint8Array(w * h);
    const probs = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - 24, y - 24);
        const idx = y * w + x;
        // Thin irregular annular plaque
        const ring = d >= 10 && d <= 12.5 + 1.5 * Math.sin(Math.atan2(y - 24, x - 24) * 5);
        if (ring) {
          gt[idx] = 1;
          probs[idx] = 0.36; // low-contrast probability typical of darker tones under global threshold
        } else if (d < 10 && d >= 8) {
          probs[idx] = 0.34; // faint inner bleed
        } else {
          probs[idx] = 0.08;
        }
      }
    }

    const atGlobal = computeCaseMetrics({
      md5hash: 'tst02_hard',
      tone: 5,
      centaurTone: 5,
      qc: '',
      split: 'test',
      mask: makeMaskObj('tst02_hard', w, h, gt),
      prob: makeProbObj('tst02_hard', w, h, probs),
      threshold: 0.5,
    });
    const atCalibrated = computeCaseMetrics({
      md5hash: 'tst02_hard',
      tone: 5,
      centaurTone: 5,
      qc: '',
      split: 'test',
      mask: makeMaskObj('tst02_hard', w, h, gt),
      prob: makeProbObj('tst02_hard', w, h, probs),
      threshold: 0.35,
    });

    const passed =
      atGlobal.dice === 0 &&
      atGlobal.emptyStatus === 'single_empty_zero' &&
      atCalibrated.dice !== null &&
      atCalibrated.dice > 0.65 &&
      atCalibrated.fpRegions.length > 0;

    results.push({
      id: 'TST-02',
      name: 'Hard Low-Contrast Irregular Boundary',
      category: 'hard',
      description: 'Thin annular lesion with low-contrast probabilities (0.36) fails at t=0.50 and recovers at t=0.35.',
      inputSummary: '48x48 thin irregular ring (prob 0.36) + inner bleed (0.34)',
      expectedOutput: 'At t=0.50: Dice=0 (single_empty_zero); at t=0.35: Dice > 0.65 & FP regions detected',
      observedOutput: `t=0.50 Dice=${atGlobal.dice?.toFixed(4)} (${atGlobal.emptyStatus}); t=0.35 Dice=${atCalibrated.dice?.toFixed(4)}, FP boxes=${atCalibrated.fpRegions.length}`,
      passed,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // TST-03: Missing data (fitzpatrick_scale = -1 and pustular exclusion)
  {
    const t0 = performance.now();
    const csvSample = [
      'md5hash,fitzpatrick_scale,fitzpatrick_centaur,label,nine_partition_label,three_partition_label,qc,url,url_alphanum',
      'hash_unlabelled,-1,3,psoriasis,non-neoplastic,non-neoplastic,1,,',
      'hash_pustular,2,2,pustular psoriasis,non-neoplastic,non-neoplastic,1,,',
      'hash_valid,4,4,psoriasis,non-neoplastic,non-neoplastic,1,,',
    ].join('\n');

    const parsed = parseFitzpatrickCsv(csvSample, 'test_sample.csv');
    const passed =
      parsed.summary.psoriasisRows === 2 &&
      parsed.summary.excludedPustularRows === 1 &&
      parsed.summary.unlabelledPsoriasisRows === 1 &&
      parsed.issues.some((i) => i.category === 'missing_tone' && i.md5hash === 'hash_unlabelled');

    results.push({
      id: 'TST-03',
      name: 'Missing Tone (-1) & Pustular Exclusion',
      category: 'missing',
      description: 'Validates that -1 rows are flagged and excluded from tone groups, and pustular psoriasis is excluded.',
      inputSummary: '3 CSV rows: 1 psoriasis (-1), 1 pustular psoriasis (II), 1 psoriasis (IV)',
      expectedOutput: 'psoriasisRows=2, excludedPustular=1, unlabelled=1, missing_tone issue raised',
      observedOutput: `psoriasisRows=${parsed.summary.psoriasisRows}, excludedPustular=${parsed.summary.excludedPustularRows}, unlabelled=${parsed.summary.unlabelledPsoriasisRows}, flagged=${parsed.issues.some((i) => i.category === 'missing_tone')}`,
      passed,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // TST-04: Known incorrect output (disjoint prediction mask)
  {
    const t0 = performance.now();
    const gt = makeRectMask(32, 32, 2, 2, 10, 10); // top-left 64 px
    const pred = makeRectMask(32, 32, 20, 20, 28, 28); // bottom-right 64 px (0 overlap)
    const probs = new Float32Array(32 * 32);
    for (let i = 0; i < probs.length; i++) probs[i] = pred[i] ? 0.95 : 0.02;

    const m = computeCaseMetrics({
      md5hash: 'tst04_disjoint',
      tone: 3,
      centaurTone: 3,
      qc: '',
      split: 'test',
      mask: makeMaskObj('tst04_disjoint', 32, 32, gt),
      prob: makeProbObj('tst04_disjoint', 32, 32, probs),
      threshold: 0.5,
    });

    const passed =
      m.dice === 0 &&
      m.iou === 0 &&
      m.fpPixels === 64 &&
      m.fnPixels === 64 &&
      m.fpRegions.length === 1 &&
      m.fnRegions.length === 1;

    results.push({
      id: 'TST-04',
      name: 'Known Disjoint Incorrect Prediction',
      category: 'known_incorrect',
      description: 'Deliberately disjoint top-left GT vs bottom-right prediction yields deterministic Dice=0 and 1 FP + 1 FN box.',
      inputSummary: 'GT [2..10, 2..10] (64 px) vs Pred [20..28, 20..28] (64 px)',
      expectedOutput: 'Dice = 0.0000, IoU = 0.0000, FP=64 px, FN=64 px',
      observedOutput: `Dice = ${m.dice?.toFixed(4)}, IoU = ${m.iou?.toFixed(4)}, FP=${m.fpPixels} px, FN=${m.fnPixels} px`,
      passed,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // TST-05: Boundary cases (both empty, identical Dice=1, tiny 4-pixel lesion)
  {
    const t0 = performance.now();
    const emptyMask = new Uint8Array(16 * 16);
    const emptyProbs = new Float32Array(16 * 16);
    const bothEmpty = computeCaseMetrics({
      md5hash: 'tst05_empty',
      tone: 1,
      centaurTone: 1,
      qc: '',
      split: 'test',
      mask: makeMaskObj('tst05_empty', 16, 16, emptyMask),
      prob: makeProbObj('tst05_empty', 16, 16, emptyProbs),
      threshold: 0.5,
    });

    const tinyMask = makeRectMask(16, 16, 6, 6, 8, 8); // 4 pixels
    const tinyProbs = new Float32Array(16 * 16);
    for (let i = 0; i < tinyProbs.length; i++) tinyProbs[i] = tinyMask[i] ? 0.9 : 0.05;
    const identicalTiny = computeCaseMetrics({
      md5hash: 'tst05_tiny',
      tone: 1,
      centaurTone: 1,
      qc: '',
      split: 'test',
      mask: makeMaskObj('tst05_tiny', 16, 16, tinyMask),
      prob: makeProbObj('tst05_tiny', 16, 16, tinyProbs),
      threshold: 0.5,
    });

    const passed =
      bothEmpty.emptyStatus === 'both_empty_excluded' &&
      bothEmpty.dice === null &&
      identicalTiny.dice === 1 &&
      identicalTiny.iou === 1 &&
      identicalTiny.gtPixels === 4;

    results.push({
      id: 'TST-05',
      name: 'Boundary: Empty Masks & Identical 4-px Lesion',
      category: 'boundary',
      description: 'Verifies both-empty exclusion rule and exact Dice=1.0000 / IoU=1.0000 on a 4-pixel lesion.',
      inputSummary: 'Case A: 0 GT & 0 Pred; Case B: identical 2x2 (4 px) lesion',
      expectedOutput: 'Case A: null (both_empty_excluded); Case B: Dice=1.0000, IoU=1.0000',
      observedOutput: `Case A: ${bothEmpty.dice === null ? 'null' : bothEmpty.dice} (${bothEmpty.emptyStatus}); Case B: Dice=${identicalTiny.dice?.toFixed(4)}, IoU=${identicalTiny.iou?.toFixed(4)}`,
      passed,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  // TST-06: Dimension mismatch rejection (no silent resize)
  {
    const t0 = performance.now();
    const mask64 = makeMaskObj('tst06_mismatch', 64, 64, new Uint8Array(64 * 64));
    const prob32 = makeProbObj('tst06_mismatch', 32, 32, new Float32Array(32 * 32));
    let caughtMessage = '';
    let rejected = false;
    try {
      assertDimensionsMatch(mask64, prob32);
    } catch (err) {
      if (err instanceof DimensionMismatchError) {
        rejected = true;
        caughtMessage = err.message;
      }
    }

    results.push({
      id: 'TST-06',
      name: 'Dimension Mismatch Rejection',
      category: 'validation',
      description: 'Ensures mismatched mask (64x64) and probability map (32x32) are rejected instead of silently resized.',
      inputSummary: 'Mask 64x64 px vs Probability map 32x32 px',
      expectedOutput: 'Throws DimensionMismatchError without resizing',
      observedOutput: rejected ? `Rejected: ${caughtMessage}` : 'Accepted unexpectedly',
      passed: rejected,
      durationMs: Number((performance.now() - t0).toFixed(2)),
    });
  }

  return results;
}
