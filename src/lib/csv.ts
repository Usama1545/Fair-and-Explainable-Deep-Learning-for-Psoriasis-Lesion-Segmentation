import {
  DatasetRow,
  DatasetSummary,
  FITZPATRICK_TONES,
  FitzpatrickTone,
  ValidationIssue,
} from '../types/fairness';

export const DEFAULT_GITHUB_BLOB_URL =
  'https://github.com/Usama1545/Fair-and-Explainable-Deep-Learning-for-Psoriasis-Lesion-Segmentation-Across-Diverse-Skin-Tones/blob/main/fitzpatrick17k.csv';

export function toRawGitHubUrl(url: string): string {
  const trimmed = url.trim();
  if (trimmed.includes('github.com/') && trimmed.includes('/blob/')) {
    return trimmed
      .replace('https://github.com/', 'https://raw.githubusercontent.com/')
      .replace('/blob/', '/');
  }
  return trimmed;
}

export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

function parseToneValue(raw: string | undefined): number {
  if (!raw) return -1;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (Number.isNaN(parsed) || parsed < 1 || parsed > 6) {
    return -1;
  }
  return parsed;
}

export interface ParsedCsvResult {
  rows: DatasetRow[];
  psoriasisRows: DatasetRow[];
  summary: DatasetSummary;
  issues: ValidationIssue[];
}

export function parseFitzpatrickCsv(
  csvText: string,
  sourceName: string
): ParsedCsvResult {
  const lowerName = sourceName.toLowerCase();
  if (lowerName.includes('student_drift_dataset_6000')) {
    throw new Error(
      'Rejected file: student_drift_dataset_6000.csv is a tabular drift file and must never be used as psoriasis lesion ground truth.'
    );
  }

  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) {
    throw new Error('CSV file appears empty or contains only a header row.');
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const idx = {
    md5hash: headers.indexOf('md5hash'),
    fitzpatrick_scale: headers.indexOf('fitzpatrick_scale'),
    fitzpatrick_centaur: headers.indexOf('fitzpatrick_centaur'),
    label: headers.indexOf('label'),
    nine_partition_label: headers.indexOf('nine_partition_label'),
    three_partition_label: headers.indexOf('three_partition_label'),
    qc: headers.indexOf('qc'),
    url: headers.indexOf('url'),
    url_alphanum: headers.indexOf('url_alphanum'),
    patient_id:
      headers.indexOf('patient_id') !== -1
        ? headers.indexOf('patient_id')
        : headers.indexOf('patient_key'),
  };

  if (idx.md5hash === -1 || idx.fitzpatrick_scale === -1 || idx.label === -1) {
    throw new Error(
      'CSV missing required columns (md5hash, fitzpatrick_scale, label). If this is a tabular drift dataset, do not upload it here.'
    );
  }

  const hasPatientId = idx.patient_id !== -1;
  const seenHashes = new Set<string>();
  const issues: ValidationIssue[] = [];

  if (!hasPatientId) {
    issues.push({
      id: 'missing-patient-id',
      severity: 'warning',
      category: 'missing_patient_id',
      message:
        'No patient_id column found in CSV. Patient-level leakage between tuning and held-out test splits cannot be ruled out.',
      recoverable: false,
    });
  }

  const rows: DatasetRow[] = [];
  const psoriasisRows: DatasetRow[] = [];
  let excludedPustularRows = 0;
  let excludedNonPsoriasisRows = 0;
  let unlabelledPsoriasisRows = 0;
  let duplicateHashCount = 0;
  let annotatorComparedCount = 0;
  let annotatorExactMatches = 0;

  const agreementMatrix: number[][] = Array.from({ length: 6 }, () =>
    Array.from({ length: 6 }, () => 0)
  );
  const toneCounts: Record<FitzpatrickTone, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
    6: 0,
  };

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const md5hash = (cols[idx.md5hash] ?? '').trim();

    if (!md5hash) {
      issues.push({
        id: `missing-md5-${i}`,
        severity: 'error',
        category: 'invalid_file',
        message: `Row ${i + 1} is missing an md5hash identifier and was flagged.`,
        recoverable: true,
      });
      continue;
    }

    const isDuplicate = seenHashes.has(md5hash);
    if (isDuplicate) {
      duplicateHashCount++;
      issues.push({
        id: `dup-md5-${md5hash}-${i}`,
        severity: 'warning',
        category: 'duplicate_md5',
        md5hash,
        message: `Duplicate md5hash "${md5hash}" detected at CSV row ${i + 1}.`,
        recoverable: true,
      });
    }
    seenHashes.add(md5hash);

    const scale = parseToneValue(cols[idx.fitzpatrick_scale]);
    const centaur =
      idx.fitzpatrick_centaur !== -1
        ? parseToneValue(cols[idx.fitzpatrick_centaur])
        : -1;
    const rawLabel = (cols[idx.label] ?? '').trim();
    const normLabel = rawLabel.toLowerCase();

    const isPustularExcluded = normLabel === 'pustular psoriasis';
    const isPsoriasisCohort = normLabel === 'psoriasis';
    const isUnlabelled = scale === -1;

    if (isPustularExcluded) {
      excludedPustularRows++;
    } else if (!isPsoriasisCohort) {
      excludedNonPsoriasisRows++;
    }

    const row: DatasetRow = {
      rowIndex: i,
      md5hash,
      fitzpatrick_scale: scale,
      fitzpatrick_centaur: centaur,
      label: rawLabel,
      nine_partition_label:
        idx.nine_partition_label !== -1
          ? (cols[idx.nine_partition_label] ?? '').trim()
          : '',
      three_partition_label:
        idx.three_partition_label !== -1
          ? (cols[idx.three_partition_label] ?? '').trim()
          : '',
      qc: idx.qc !== -1 ? (cols[idx.qc] ?? '').trim() : '',
      url: idx.url !== -1 ? (cols[idx.url] ?? '').trim() : '',
      url_alphanum:
        idx.url_alphanum !== -1 ? (cols[idx.url_alphanum] ?? '').trim() : '',
      patient_id:
        idx.patient_id !== -1 ? (cols[idx.patient_id] ?? '').trim() : undefined,
      isDuplicate,
      isUnlabelled,
      isPustularExcluded,
      isPsoriasisCohort,
      imageStatus: 'not_fetched',
    };

    rows.push(row);

    if (isPsoriasisCohort) {
      psoriasisRows.push(row);
      if (isUnlabelled) {
        unlabelledPsoriasisRows++;
        issues.push({
          id: `unlabelled-${md5hash}-${i}`,
          severity: 'warning',
          category: 'missing_tone',
          md5hash,
          message: `Psoriasis case ${md5hash} has fitzpatrick_scale = -1 (unlabelled); excluded from tone-group comparisons.`,
          recoverable: false,
        });
      } else {
        const tone = scale as FitzpatrickTone;
        toneCounts[tone]++;
      }

      if (scale >= 1 && scale <= 6 && centaur >= 1 && centaur <= 6) {
        annotatorComparedCount++;
        agreementMatrix[scale - 1][centaur - 1]++;
        if (scale === centaur) {
          annotatorExactMatches++;
        }
      }
    }
  }

  // Ensure toneCounts keys are typed cleanly
  for (const t of FITZPATRICK_TONES) {
    toneCounts[t] = toneCounts[t] ?? 0;
  }

  const annotatorAgreementRate =
    annotatorComparedCount > 0
      ? annotatorExactMatches / annotatorComparedCount
      : null;

  return {
    rows,
    psoriasisRows,
    summary: {
      sourceName,
      totalRows: rows.length,
      psoriasisRows: psoriasisRows.length,
      excludedPustularRows,
      excludedNonPsoriasisRows,
      unlabelledPsoriasisRows,
      duplicateHashCount,
      hasPatientId,
      annotatorAgreementRate,
      annotatorComparedCount,
      annotatorExactMatches,
      agreementMatrix,
      toneCounts,
    },
    issues,
  };
}
