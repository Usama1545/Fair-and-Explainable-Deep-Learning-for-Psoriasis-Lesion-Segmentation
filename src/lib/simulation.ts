import {
  DatasetRow,
  FITZPATRICK_TONES,
  FitzpatrickTone,
  LoadedImageAsset,
  LoadedMask,
  LoadedProbMap,
} from '../types/fairness';

function hashStrToSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SKIN_RGB: Record<FitzpatrickTone, [number, number, number]> = {
  1: [238, 206, 186],
  2: [224, 182, 152],
  3: [198, 148, 114],
  4: [164, 112, 78],
  5: [120, 76, 50],
  6: [74, 46, 30],
};

// Realistic tone-dependent baseline confidence bias so global thresholding under-segments darker tones
const TONE_CONFIDENCE_SCALE: Record<FitzpatrickTone, number> = {
  1: 0.92,
  2: 0.90,
  3: 0.84,
  4: 0.76,
  5: 0.65,
  6: 0.56,
};

export interface SimulationBundle {
  rows: DatasetRow[];
  images: Map<string, LoadedImageAsset>;
  masks: Map<string, LoadedMask>;
  probMaps: Map<string, LoadedProbMap>;
}

export function generateIllustrativeSimulation(
  existingPsoriasisRows: DatasetRow[],
  maxPerTone = 14
): SimulationBundle {
  const images = new Map<string, LoadedImageAsset>();
  const masks = new Map<string, LoadedMask>();
  const probMaps = new Map<string, LoadedProbMap>();

  let selectedRows: DatasetRow[] = [];

  if (existingPsoriasisRows.length > 0) {
    for (const tone of FITZPATRICK_TONES) {
      const matching = existingPsoriasisRows
        .filter((r) => !r.isUnlabelled && r.fitzpatrick_scale === tone)
        .slice(0, maxPerTone);
      selectedRows.push(...matching);
    }
  }

  // If no CSV was loaded yet, build an illustrative synthetic cohort matching Fitzpatrick17k proportions
  if (selectedRows.length === 0) {
    const counts: Record<FitzpatrickTone, number> = {
      1: 12,
      2: 14,
      3: 12,
      4: 10,
      5: 8,
      6: 6,
    };
    let idx = 1;
    for (const tone of FITZPATRICK_TONES) {
      for (let k = 0; k < counts[tone]; k++) {
        const md5 = `sim_${tone}_${String(k + 1).padStart(3, '0')}`;
        const centaur =
          k % 4 === 0 && tone < 6 ? tone + 1 : tone;
        selectedRows.push({
          rowIndex: idx++,
          md5hash: md5,
          fitzpatrick_scale: tone,
          fitzpatrick_centaur: centaur,
          label: 'psoriasis',
          nine_partition_label: 'non-neoplastic inflammatory',
          three_partition_label: 'non-neoplastic',
          qc: '1 Diagnostic',
          url: '',
          url_alphanum: md5,
          isDuplicate: false,
          isUnlabelled: false,
          isPustularExcluded: false,
          isPsoriasisCohort: true,
          imageStatus: 'loaded',
        });
      }
    }
  }

  const size = 96;
  const total = size * size;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  for (const row of selectedRows) {
    const tone = (row.fitzpatrick_scale >= 1 && row.fitzpatrick_scale <= 6
      ? row.fitzpatrick_scale
      : 3) as FitzpatrickTone;
    const rng = makeRng(hashStrToSeed(row.md5hash));

    const cx = size * (0.42 + rng() * 0.16);
    const cy = size * (0.42 + rng() * 0.16);
    const rx = size * (0.16 + rng() * 0.12);
    const ry = size * (0.14 + rng() * 0.12);
    const phase1 = rng() * Math.PI * 2;
    const phase2 = rng() * Math.PI * 2;
    const confScale = TONE_CONFIDENCE_SCALE[tone];

    // Shift predicted center slightly to produce realistic FP/FN edge discrepancies
    const predShiftX = (rng() - 0.5) * 6;
    const predShiftY = (rng() - 0.5) * 6;

    const binary = new Uint8Array(total);
    const probs = new Float32Array(total);
    let gtCount = 0;

    const imgData = ctx ? ctx.createImageData(size, size) : null;
    const [baseR, baseG, baseB] = SKIN_RGB[tone];

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const dx = x - cx;
        const dy = y - cy;
        const angle = Math.atan2(dy, dx);
        const ripple =
          1 +
          0.16 * Math.sin(3 * angle + phase1) +
          0.1 * Math.cos(5 * angle + phase2);
        const normDist = Math.sqrt((dx / (rx * ripple)) ** 2 + (dy / (ry * ripple)) ** 2);

        const isGt = normDist <= 1.0 ? 1 : 0;
        binary[i] = isGt;
        if (isGt) gtCount++;

        // Predicted probability field (shifted + tone-calibrated + boundary blur)
        const pdx = x - (cx + predShiftX);
        const pdy = y - (cy + predShiftY);
        const pAngle = Math.atan2(pdy, pdx);
        const pRipple =
          1 +
          0.14 * Math.sin(3 * pAngle + phase1 + 0.35) +
          0.08 * Math.cos(4 * pAngle + phase2);
        const pNorm = Math.sqrt(
          (pdx / (rx * pRipple * (0.98 + (rng() - 0.5) * 0.04))) ** 2 +
            (pdy / (ry * pRipple)) ** 2
        );

        const rawSignal = 1 / (1 + Math.exp((pNorm - 0.98) * 5.5));
        const noise = (rng() - 0.5) * 0.08;
        const prob = Math.min(0.99, Math.max(0.01, rawSignal * confScale + noise));
        probs[i] = prob;

        if (imgData) {
          const p = i * 4;
          const tex = (rng() - 0.5) * 10;
          if (isGt) {
            // Erythematous plaque + silvery scale hint calibrated to skin tone
            const scaleSpot = rng() > 0.72 ? 28 : 0;
            imgData.data[p] = Math.min(255, Math.max(0, baseR * 0.85 + 48 + scaleSpot + tex));
            imgData.data[p + 1] = Math.min(255, Math.max(0, baseG * 0.72 + scaleSpot + tex));
            imgData.data[p + 2] = Math.min(255, Math.max(0, baseB * 0.72 + scaleSpot + tex));
          } else {
            imgData.data[p] = Math.min(255, Math.max(0, baseR + tex));
            imgData.data[p + 1] = Math.min(255, Math.max(0, baseG + tex));
            imgData.data[p + 2] = Math.min(255, Math.max(0, baseB + tex));
          }
          imgData.data[p + 3] = 255;
        }
      }
    }

    let dataUrl = '';
    if (ctx && imgData) {
      ctx.putImageData(imgData, 0, 0);
      dataUrl = canvas.toDataURL('image/png');
    }

    images.set(row.md5hash, {
      md5hash: row.md5hash,
      filename: `${row.md5hash}_simulated.png`,
      width: size,
      height: size,
      dataUrl,
      isSimulated: true,
    });

    masks.set(row.md5hash, {
      md5hash: row.md5hash,
      filename: `${row.md5hash}_sim_mask.png`,
      width: size,
      height: size,
      binary,
      pixelCount: gtCount,
      isSimulated: true,
    });

    probMaps.set(row.md5hash, {
      md5hash: row.md5hash,
      filename: `${row.md5hash}_sim_prob.npy`,
      width: size,
      height: size,
      probs,
      sourceType: 'simulated',
      isSimulated: true,
    });
  }

  return { rows: selectedRows, images, masks, probMaps };
}
