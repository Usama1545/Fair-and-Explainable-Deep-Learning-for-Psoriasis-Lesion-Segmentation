import {
  AnalysisResults,
  DatasetRow,
  DatasetSummary,
  HumanReviewDecision,
  MIN_VALID_GROUP_N,
} from '../types/fairness';

export function triggerTextDownload(
  content: string,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function buildPerImageCsv(analysis: AnalysisResults): string {
  const headers = [
    'md5hash',
    'fitzpatrick_scale',
    'fitzpatrick_centaur',
    'split',
    'global_threshold',
    'global_dice',
    'global_iou',
    'global_empty_status',
    'global_fp_pct',
    'global_fn_pct',
    'per_tone_threshold',
    'per_tone_dice',
    'per_tone_iou',
    'per_tone_empty_status',
    'per_tone_fp_pct',
    'per_tone_fn_pct',
    'is_simulated',
  ];

  const rows = analysis.allCases.map((c) => [
    c.md5hash,
    c.tone,
    c.centaurTone,
    c.split,
    c.globalMetrics.thresholdUsed.toFixed(2),
    c.globalMetrics.dice !== null ? c.globalMetrics.dice.toFixed(6) : 'UNDEFINED_EMPTY',
    c.globalMetrics.iou !== null ? c.globalMetrics.iou.toFixed(6) : 'UNDEFINED_EMPTY',
    c.globalMetrics.emptyStatus,
    c.globalMetrics.fpPct.toFixed(2),
    c.globalMetrics.fnPct.toFixed(2),
    c.perToneMetrics.thresholdUsed.toFixed(2),
    c.perToneMetrics.dice !== null ? c.perToneMetrics.dice.toFixed(6) : 'UNDEFINED_EMPTY',
    c.perToneMetrics.iou !== null ? c.perToneMetrics.iou.toFixed(6) : 'UNDEFINED_EMPTY',
    c.perToneMetrics.emptyStatus,
    c.perToneMetrics.fpPct.toFixed(2),
    c.perToneMetrics.fnPct.toFixed(2),
    String(c.isSimulated),
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

export function buildSummaryJson(
  datasetSummary: DatasetSummary | null,
  analysis: AnalysisResults,
  psoriasisRows: DatasetRow[]
): string {
  const imagesLoaded = psoriasisRows.filter((r) => r.imageStatus === 'loaded').length;
  const imagesFailed = psoriasisRows.filter((r) => r.imageStatus === 'failed').length;

  const payload = {
    title: 'Fitzpatrick Thresholding Fairness Review',
    author: 'Usama Yasin (MSCS, Fa26-mscs-006)',
    disclaimer: 'Research prototype only. Not a diagnostic tool.',
    isSimulated: analysis.isSimulated,
    reproducibleSeed: analysis.seed,
    minValidGroupSampleSize: MIN_VALID_GROUP_N,
    dataset: datasetSummary
      ? {
          sourceName: datasetSummary.sourceName,
          totalRows: datasetSummary.totalRows,
          psoriasisRows: datasetSummary.psoriasisRows,
          excludedPustularRows: datasetSummary.excludedPustularRows,
          unlabelledPsoriasisRows: datasetSummary.unlabelledPsoriasisRows,
          duplicateHashCount: datasetSummary.duplicateHashCount,
          hasPatientId: datasetSummary.hasPatientId,
          annotatorAgreementRate: datasetSummary.annotatorAgreementRate,
          imagesLoaded,
          imagesFailed,
        }
      : null,
    thresholdAnalysis: {
      tuningCount: analysis.tuningCount,
      testCount: analysis.testCount,
      globalThreshold: analysis.globalThreshold,
      perToneThresholds: analysis.perToneThresholds,
      subgroupGapGlobal: analysis.subgroupGapGlobal,
      subgroupGapPerTone: analysis.subgroupGapPerTone,
      validSubgroupGapGlobal: analysis.validSubgroupGapGlobal,
      validSubgroupGapPerTone: analysis.validSubgroupGapPerTone,
      bothEmptyExcludedTotal: analysis.bothEmptyExcludedTotal,
      singleEmptyZeroTotal: analysis.singleEmptyZeroTotal,
      groupStats: analysis.groupStats.map((g) => ({
        tone: g.tone,
        roman: g.roman,
        n: g.n,
        validForComparison: g.validForComparison,
        excludedEmptyCount: g.excludedEmptyCount,
        globalDiceMean: g.globalDiceMean,
        globalDiceMedian: g.globalDiceMedian,
        globalDiceSd: g.globalDiceSd,
        globalIouMean: g.globalIouMean,
        perToneThreshold: g.perToneThreshold,
        perToneDiceMean: g.perToneDiceMean,
        perToneDiceMedian: g.perToneDiceMedian,
        perToneDiceSd: g.perToneDiceSd,
        perToneIouMean: g.perToneIouMean,
        diceDelta: g.diceDelta,
      })),
    },
  };

  return JSON.stringify(payload, null, 2);
}

export function buildMarkdownReport(params: {
  datasetSummary: DatasetSummary | null;
  psoriasisRows: DatasetRow[];
  analysis: AnalysisResults | null;
  masksCount: number;
  probMapsCount: number;
  decisions: Map<string, HumanReviewDecision>;
}): string {
  const { datasetSummary, psoriasisRows, analysis, masksCount, probMapsCount, decisions } =
    params;

  const imagesLoaded = psoriasisRows.filter((r) => r.imageStatus === 'loaded').length;
  const imagesFailed = psoriasisRows.filter((r) => r.imageStatus === 'failed').length;
  const fmt = (v: number | null | undefined, digits = 4) =>
    v !== null && v !== undefined ? v.toFixed(digits) : 'N/A';

  const simBanner = analysis?.isSimulated
    ? '\n> **SIMULATION NOTICE**: Metrics in this report were computed under **Illustrative Simulation Mode** (synthetic images, masks, and probability maps) and are tagged as simulated.\n'
    : '';

  const groupRows = analysis
    ? analysis.groupStats
        .map(
          (g) =>
            `| Type ${g.roman} | ${g.n}${g.validForComparison ? '' : ' (not valid <30)'} | ${fmt(g.globalDiceMean)} | ${fmt(g.globalDiceSd)} | ${fmt(g.globalIouMean)} | ${g.perToneThreshold !== null ? g.perToneThreshold.toFixed(2) : 'N/A'} | ${fmt(g.perToneDiceMean)} | ${fmt(g.perToneDiceSd)} | ${fmt(g.perToneIouMean)} | ${g.diceDelta !== null ? (g.diceDelta >= 0 ? '+' : '') + g.diceDelta.toFixed(4) : 'N/A'} |`
        )
        .join('\n')
    : '| No mask/probability map pairs evaluated yet | — | — | — | — | — | — | — | — | — |';

  return `# Fitzpatrick Thresholding Fairness Review — Research Audit Report

**Course Project:** Intro to AI — *Fair and Explainable Deep Learning for Psoriasis Lesion Segmentation Across Diverse Skin Tones*  
**Author:** Usama Yasin (MSCS, Fa26-mscs-006)  
**Reference Paper:** *Fitzpatrick Thresholding for Skin Image Segmentation* (Stothers, Xu, Reeves, Gracey; arXiv:2510.06655; MICCAI 2025 ISIC Workshop)  
**Notice:** This is an academic research prototype for segmentation threshold auditing. It is **not a diagnostic tool** and produces no clinical diagnosis, severity score, or treatment recommendation.
${simBanner}
---

## 1. Problem Statement
Lesion segmentation models evaluated across diverse patient populations often exhibit degraded overlap performance on darker Fitzpatrick skin tones (V–VI). Applying a single global binarization threshold across all skin tones can obscure subgroup disparities and systematically under-segment or mis-bound lesions in underrepresented tone groups.

## 2. Prototype Workflow
1. **Cohort Ingestion & Validation:** Load \`fitzpatrick17k.csv\` (or custom dataset), keep exact \`label == "psoriasis"\` rows, exclude \`"pustular psoriasis"\` variants, flag \`fitzpatrick_scale == -1\` unlabelled rows, and inspect optional \`patient_id\` presence.
2. **Asset Pairing & Dimension Check:** Pair skin images, ground-truth PNG masks, and model probability maps (PNG or \`.npy\`) strictly by \`md5hash\`. Reject dimension mismatches without silent resizing.
3. **Reproducible Split:** Partition evaluable cases into separate Tuning and Held-Out Test splits using fixed seed \`${analysis?.seed ?? 202510}\`.
4. **Threshold Calibration:** Sweep thresholds \`0.05..0.95\` (step \`0.05\`) on the Tuning split to pick one global threshold (baseline) and per-tone thresholds (Fitzpatrick I–VI) maximizing mean Dice.
5. **Held-Out Evaluation & Human Audit:** Evaluate both strategies on the Held-Out Test split, visualize FP/FN bounding regions, review flagged cases, and inspect structured explainability suggestions.

## 3. Dataset Summary
- **Source:** ${datasetSummary?.sourceName ?? 'No CSV loaded'}
- **Total CSV Rows:** ${datasetSummary?.totalRows ?? 0}
- **Psoriasis Cohort Rows:** ${datasetSummary?.psoriasisRows ?? 0}
- **Excluded Pustular Psoriasis Rows:** ${datasetSummary?.excludedPustularRows ?? 0}
- **Unlabelled Tone Rows (-1, excluded from tone comparisons):** ${datasetSummary?.unlabelledPsoriasisRows ?? 0}
- **Duplicate md5hash Rows Flagged:** ${datasetSummary?.duplicateHashCount ?? 0}
- **Patient ID Present:** ${datasetSummary?.hasPatientId ? 'Yes' : 'No (patient-level leakage cannot be ruled out)'}
- **Annotator Agreement (fitzpatrick_scale vs fitzpatrick_centaur):** ${datasetSummary?.annotatorAgreementRate !== null && datasetSummary?.annotatorAgreementRate !== undefined ? (datasetSummary.annotatorAgreementRate * 100).toFixed(1) + '%' : 'N/A'} (${datasetSummary?.annotatorExactMatches ?? 0}/${datasetSummary?.annotatorComparedCount ?? 0})
- **Images Loaded / Failed:** ${imagesLoaded} loaded / ${imagesFailed} failed
- **Masks Uploaded / Pending:** ${masksCount} uploaded / ${Math.max(0, (datasetSummary?.psoriasisRows ?? 0) - masksCount)} pending
- **Probability Maps Uploaded:** ${probMapsCount}

## 4. Implemented Prototype Functions
- **Reproduced:** Threshold sweep (\`0.05..0.95\`), per-group Dice and IoU, empty-mask handling, subgroup gap calculation, failure-region bounding box extraction, and human review override logging.
- **Not Reproduced:** Training deep segmentation backbones (U-Net, ResU-Net, SETR-small), clinical validation, and any diagnostic claims. Probability maps are imported as documented model outputs.
- **Explainability Extension:** Gemini-powered structured audit assistant describes boundary disagreements strictly from computed metrics and spatial bounding-box summaries.

## 5. Threshold Results (Held-Out Test Split)
- **Evaluated Cases:** Tuning = ${analysis?.tuningCount ?? 0}, Held-Out Test = ${analysis?.testCount ?? 0}
- **Global Baseline Threshold:** ${analysis ? analysis.globalThreshold.toFixed(2) : 'Masks pending'}
- **Subgroup Gap (All Groups with Data):** Global = ${fmt(analysis?.subgroupGapGlobal)} | Per-Tone = ${fmt(analysis?.subgroupGapPerTone)}
- **Subgroup Gap (Valid Groups n >= ${MIN_VALID_GROUP_N}):** Global = ${fmt(analysis?.validSubgroupGapGlobal)} | Per-Tone = ${fmt(analysis?.validSubgroupGapPerTone)}
- **Empty Mask Cases:** Both empty (excluded) = ${analysis?.bothEmptyExcludedTotal ?? 0} | Single empty (Dice=0, flagged) = ${analysis?.singleEmptyZeroTotal ?? 0}

| Tone Group | Test n | Global Dice Mean | Global Dice SD | Global IoU Mean | Per-Tone Thresh | Per-Tone Dice Mean | Per-Tone Dice SD | Per-Tone IoU Mean | Mean Dice Delta |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
${groupRows}

## 6. Evaluation & Human Review Log
- **Human Review Decisions Logged:** ${decisions.size} (Reviewer overrides are tagged as \`isGroundTruth: false\` and logged with timestamps; they are never silently converted to ground truth.)

## 7. Limitations
1. **Small Type VI Sample Size:** Fitzpatrick Type VI representation is small; groups with \`n < ${MIN_VALID_GROUP_N}\` are flagged as not valid for statistical comparison.
2. **Annotator Disagreement:** Primary (\`fitzpatrick_scale\`) and secondary (\`fitzpatrick_centaur\`) skin-tone labels frequently disagree; they are never averaged.
3. **Missing Patient Identifier:** Base \`fitzpatrick17k.csv\` lacks a \`patient_id\` column, so patient-level split leakage cannot be ruled out unless supplied in an uploaded metadata file.
4. **Subset / Handmade Masks:** Ground-truth masks are not shipped in \`fitzpatrick17k.csv\` and may exist only for a hand-annotated subset (or simulated mode if explicitly selected).
5. **Overlap Metric Limits:** Pixel overlap metrics (Dice, IoU) do not measure clinical utility or dermatological diagnostic validity.
6. **Scope of Fairness Claims:** Findings apply strictly to the uploaded images, masks, probability maps, and Fitzpatrick groups tested.
`;
}
