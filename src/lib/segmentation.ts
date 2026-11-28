import {
  BoundingBoxRegion,
  CaseMetrics,
  EmptyMaskStatus,
  FitzpatrickTone,
  LoadedMask,
  LoadedProbMap,
} from '../types/fairness';

export class DimensionMismatchError extends Error {
  constructor(
    public md5hash: string,
    public maskDims: [number, number],
    public probDims: [number, number]
  ) {
    super(
      `Dimension mismatch for "${md5hash}": ground-truth mask is ${maskDims[0]}x${maskDims[1]} px, but probability map is ${probDims[0]}x${probDims[1]} px. Files were rejected without silent resizing.`
    );
    this.name = 'DimensionMismatchError';
  }
}

export function assertDimensionsMatch(mask: LoadedMask, prob: LoadedProbMap): void {
  if (mask.width !== prob.width || mask.height !== prob.height) {
    throw new DimensionMismatchError(
      mask.md5hash,
      [mask.width, mask.height],
      [prob.width, prob.height]
    );
  }
}

function describeBoxLocation(
  x: number,
  y: number,
  w: number,
  h: number,
  imgW: number,
  imgH: number
): string {
  const cx = (x + w / 2) / imgW;
  const cy = (y + h / 2) / imgH;

  const vert = cy < 0.36 ? 'upper' : cy > 0.64 ? 'lower' : 'central';
  const horiz = cx < 0.36 ? 'left' : cx > 0.64 ? 'right' : 'midline';

  if (vert === 'central' && horiz === 'midline') {
    return 'central region';
  }
  return `${vert}-${horiz} edge`;
}

export function extractFailureRegions(
  binaryMask: Uint8Array,
  width: number,
  height: number,
  type: 'FP' | 'FN',
  maxRegions = 4
): BoundingBoxRegion[] {
  const total = width * height;
  const visited = new Uint8Array(total);
  const regions: BoundingBoxRegion[] = [];
  const queue = new Int32Array(total);

  for (let idx = 0; idx < total; idx++) {
    if (binaryMask[idx] === 0 || visited[idx] === 1) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = idx;
    visited[idx] = 1;

    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    let area = 0;

    while (head < tail) {
      const curr = queue[head++];
      const cy = Math.floor(curr / width);
      const cx = curr - cy * width;
      area++;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;

      // 4-connected neighbors
      if (cx > 0) {
        const n = curr - 1;
        if (binaryMask[n] === 1 && visited[n] === 0) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (cx + 1 < width) {
        const n = curr + 1;
        if (binaryMask[n] === 1 && visited[n] === 0) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (cy > 0) {
        const n = curr - width;
        if (binaryMask[n] === 1 && visited[n] === 0) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (cy + 1 < height) {
        const n = curr + width;
        if (binaryMask[n] === 1 && visited[n] === 0) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }

    // Filter out single-pixel noise only if large images; keep tiny regions for small lesions
    const minArea = total > 2500 ? 3 : 1;
    if (area >= minArea) {
      const boxW = maxX - minX + 1;
      const boxH = maxY - minY + 1;
      regions.push({
        type,
        x: minX,
        y: minY,
        w: boxW,
        h: boxH,
        areaPixels: area,
        areaPct: Number(((area / total) * 100).toFixed(2)),
        locationLabel: describeBoxLocation(minX, minY, boxW, boxH, width, height),
      });
    }
  }

  regions.sort((a, b) => b.areaPixels - a.areaPixels);
  return regions.slice(0, maxRegions);
}

export function computeQuickDice(
  mask: LoadedMask,
  prob: LoadedProbMap,
  threshold: number
): { dice: number | null; iou: number | null; emptyStatus: EmptyMaskStatus } {
  assertDimensionsMatch(mask, prob);
  const total = mask.width * mask.height;
  let tp = 0;
  let gtCount = 0;
  let predCount = 0;

  for (let i = 0; i < total; i++) {
    const gt = mask.binary[i];
    const pred = prob.probs[i] >= threshold ? 1 : 0;
    if (gt === 1) gtCount++;
    if (pred === 1) predCount++;
    if (gt === 1 && pred === 1) tp++;
  }

  if (gtCount === 0 && predCount === 0) {
    return { dice: null, iou: null, emptyStatus: 'both_empty_excluded' };
  }
  if (gtCount === 0 || predCount === 0) {
    return { dice: 0, iou: 0, emptyStatus: 'single_empty_zero' };
  }

  const dice = (2 * tp) / (gtCount + predCount);
  const union = gtCount + predCount - tp;
  const iou = union > 0 ? tp / union : 0;
  return { dice, iou, emptyStatus: 'valid' };
}

export function computeCaseMetrics(params: {
  md5hash: string;
  tone: FitzpatrickTone;
  centaurTone: number;
  qc: string;
  split: 'tuning' | 'test';
  mask: LoadedMask;
  prob: LoadedProbMap;
  threshold: number;
}): CaseMetrics {
  const { md5hash, tone, centaurTone, qc, split, mask, prob, threshold } = params;
  assertDimensionsMatch(mask, prob);

  const width = mask.width;
  const height = mask.height;
  const total = width * height;

  const fpMask = new Uint8Array(total);
  const fnMask = new Uint8Array(total);

  let tp = 0;
  let fp = 0;
  let fn = 0;
  let gtPixels = 0;
  let predPixels = 0;

  for (let i = 0; i < total; i++) {
    const gt = mask.binary[i];
    const pred = prob.probs[i] >= threshold ? 1 : 0;
    if (gt === 1) gtPixels++;
    if (pred === 1) predPixels++;
    if (gt === 1 && pred === 1) {
      tp++;
    } else if (pred === 1 && gt === 0) {
      fp++;
      fpMask[i] = 1;
    } else if (gt === 1 && pred === 0) {
      fn++;
      fnMask[i] = 1;
    }
  }

  let emptyStatus: EmptyMaskStatus = 'valid';
  let dice: number | null = null;
  let iou: number | null = null;

  if (gtPixels === 0 && predPixels === 0) {
    emptyStatus = 'both_empty_excluded';
    dice = null;
    iou = null;
  } else if (gtPixels === 0 || predPixels === 0) {
    emptyStatus = 'single_empty_zero';
    dice = 0;
    iou = 0;
  } else {
    dice = (2 * tp) / (gtPixels + predPixels);
    const union = gtPixels + predPixels - tp;
    iou = union > 0 ? tp / union : 0;
  }

  const fpRegions = fp > 0 ? extractFailureRegions(fpMask, width, height, 'FP') : [];
  const fnRegions = fn > 0 ? extractFailureRegions(fnMask, width, height, 'FN') : [];

  const summaryParts: string[] = [];
  if (emptyStatus === 'both_empty_excluded') {
    summaryParts.push('Both ground truth and prediction masks are empty (undefined, excluded from averages).');
  } else if (emptyStatus === 'single_empty_zero') {
    summaryParts.push(
      gtPixels === 0
        ? 'Ground truth mask is empty while prediction is non-empty (Dice = 0).'
        : 'Prediction mask is empty at this threshold while ground truth is non-empty (Dice = 0).'
    );
  }
  if (fpRegions.length > 0) {
    const topFp = fpRegions[0];
    summaryParts.push(
      `Primary false-positive region (${topFp.areaPct}% of image) extends beyond ground truth at the ${topFp.locationLabel}.`
    );
  }
  if (fnRegions.length > 0) {
    const topFn = fnRegions[0];
    summaryParts.push(
      `Primary false-negative region (${topFn.areaPct}% of image) under-segments the ground truth at the ${topFn.locationLabel}.`
    );
  }
  if (summaryParts.length === 0) {
    summaryParts.push('Prediction and ground truth align completely with zero false-positive or false-negative regions.');
  }

  return {
    md5hash,
    tone,
    centaurTone,
    qc,
    split,
    thresholdUsed: threshold,
    dice,
    iou,
    emptyStatus,
    tpPixels: tp,
    fpPixels: fp,
    fnPixels: fn,
    gtPixels,
    predPixels,
    tpPct: Number(((tp / total) * 100).toFixed(2)),
    fpPct: Number(((fp / total) * 100).toFixed(2)),
    fnPct: Number(((fn / total) * 100).toFixed(2)),
    fpRegions,
    fnRegions,
    boundarySummary: summaryParts.join(' '),
    isSimulated: mask.isSimulated || prob.isSimulated,
  };
}
