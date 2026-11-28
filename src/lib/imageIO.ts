import { LoadedImageAsset, LoadedMask, LoadedProbMap } from '../types/fairness';

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'bmp']);

export function extractMd5FromFilename(filename: string): string {
  const base = filename.split('/').pop() ?? filename;
  const dotIdx = base.lastIndexOf('.');
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  return stem
    .replace(/(_mask|_gt|_prob|_probs|_pred)$/i, '')
    .trim();
}

function getExtension(filename: string): string {
  const dotIdx = filename.lastIndexOf('.');
  return dotIdx > 0 ? filename.slice(dotIdx + 1).toLowerCase() : '';
}

function isImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) {
    return true;
  }
  return IMAGE_EXTENSIONS.has(getExtension(file.name));
}

async function fileToImageData(
  file: File
): Promise<{ imageData: ImageData; dataUrl: string; width: number; height: number }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Failed to read file "${file.name}".`));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () =>
      reject(new Error(`File "${file.name}" is not a valid readable image.`));
    el.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context to decode image.');
  }
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return {
    imageData,
    dataUrl,
    width: canvas.width,
    height: canvas.height,
  };
}

export async function decodeSkinImageFile(file: File): Promise<LoadedImageAsset> {
  if (!isImageFile(file)) {
    throw new Error(
      `Rejected "${file.name}": non-image files cannot be uploaded as lesion images.`
    );
  }
  const { width, height, dataUrl } = await fileToImageData(file);
  return {
    md5hash: extractMd5FromFilename(file.name),
    filename: file.name,
    width,
    height,
    dataUrl,
    isSimulated: false,
  };
}

export async function decodeMaskFile(file: File): Promise<LoadedMask> {
  if (!isImageFile(file)) {
    throw new Error(
      `Rejected "${file.name}": masks must be valid PNG or image files (non-image rejected).`
    );
  }
  const { imageData, width, height } = await fileToImageData(file);
  const total = width * height;
  const binary = new Uint8Array(total);
  let pixelCount = 0;

  const data = imageData.data;
  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const a = data[idx + 3];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const isForeground = a > 127 && (lum > 127 || r > 127 || g > 127 || b > 127);
    if (isForeground) {
      binary[i] = 1;
      pixelCount++;
    }
  }

  return {
    md5hash: extractMd5FromFilename(file.name),
    filename: file.name,
    width,
    height,
    binary,
    pixelCount,
    isSimulated: false,
  };
}

export function decodeNpyBuffer(
  buffer: ArrayBuffer,
  filename: string
): { width: number; height: number; probs: Float32Array } {
  const bytes = new Uint8Array(buffer);
  // NumPy magic string: \x93NUMPY
  if (
    bytes.length < 10 ||
    bytes[0] !== 0x93 ||
    bytes[1] !== 0x4e ||
    bytes[2] !== 0x55 ||
    bytes[3] !== 0x4d ||
    bytes[4] !== 0x50 ||
    bytes[5] !== 0x59
  ) {
    throw new Error(`Invalid .npy file "${filename}": missing NUMPY magic header.`);
  }

  const major = bytes[6];
  let headerLen = 0;
  let headerOffset = 0;
  if (major === 1) {
    const view = new DataView(buffer);
    headerLen = view.getUint16(8, true);
    headerOffset = 10;
  } else if (major === 2 || major === 3) {
    const view = new DataView(buffer);
    headerLen = view.getUint32(8, true);
    headerOffset = 12;
  } else {
    throw new Error(`Unsupported .npy format version ${major} in "${filename}".`);
  }

  const headerStr = new TextDecoder('latin1').decode(
    bytes.slice(headerOffset, headerOffset + headerLen)
  );
  const descrMatch = headerStr.match(/'descr'\s*:\s*'([^']+)'/);
  const fortranMatch = headerStr.match(/'fortran_order'\s*:\s*(True|False)/);
  const shapeMatch = headerStr.match(/'shape'\s*:\s*\(([^)]+)\)/);

  if (!descrMatch || !shapeMatch) {
    throw new Error(`Could not parse .npy header metadata in "${filename}".`);
  }

  const descr = descrMatch[1];
  const fortranOrder = fortranMatch ? fortranMatch[1] === 'True' : false;
  if (fortranOrder) {
    throw new Error(
      `Unsupported Fortran-order .npy array in "${filename}". Export as C-order (row-major).`
    );
  }

  const dims = shapeMatch[1]
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => Number.parseInt(s, 10));

  let height = 0;
  let width = 0;
  if (dims.length === 2) {
    height = dims[0];
    width = dims[1];
  } else if (dims.length === 3 && dims[2] === 1) {
    height = dims[0];
    width = dims[1];
  } else if (dims.length === 3 && dims[0] === 1) {
    height = dims[1];
    width = dims[2];
  } else {
    throw new Error(
      `Unsupported .npy shape (${dims.join(', ')}) in "${filename}". Expected 2D (H, W).`
    );
  }

  const dataOffset = headerOffset + headerLen;
  const total = height * width;
  const probs = new Float32Array(total);
  const view = new DataView(buffer, dataOffset);

  if (descr === '<f4' || descr === 'f4') {
    for (let i = 0; i < total; i++) {
      probs[i] = Math.min(1, Math.max(0, view.getFloat32(i * 4, true)));
    }
  } else if (descr === '<f8' || descr === 'f8') {
    for (let i = 0; i < total; i++) {
      probs[i] = Math.min(1, Math.max(0, view.getFloat64(i * 8, true)));
    }
  } else if (descr === '|u1' || descr === 'u1') {
    let maxVal = 0;
    for (let i = 0; i < total; i++) {
      const v = bytes[dataOffset + i];
      if (v > maxVal) maxVal = v;
    }
    const scale = maxVal > 1 ? 255 : 1;
    for (let i = 0; i < total; i++) {
      probs[i] = Math.min(1, Math.max(0, bytes[dataOffset + i] / scale));
    }
  } else {
    throw new Error(
      `Unsupported .npy dtype "${descr}" in "${filename}". Supported: float32 (<f4), float64 (<f8), uint8 (|u1).`
    );
  }

  return { width, height, probs };
}

export async function decodeProbMapFile(file: File): Promise<LoadedProbMap> {
  const ext = getExtension(file.name);
  const md5hash = extractMd5FromFilename(file.name);

  if (ext === 'npy') {
    const buffer = await file.arrayBuffer();
    const { width, height, probs } = decodeNpyBuffer(buffer, file.name);
    return {
      md5hash,
      filename: file.name,
      width,
      height,
      probs,
      sourceType: 'npy',
      isSimulated: false,
    };
  }

  if (!isImageFile(file)) {
    throw new Error(
      `Rejected "${file.name}": probability maps must be grayscale PNG/image or .npy files.`
    );
  }

  const { imageData, width, height } = await fileToImageData(file);
  const total = width * height;
  const probs = new Float32Array(total);
  const data = imageData.data;

  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    const lum = (0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]) / 255;
    probs[i] = Math.min(1, Math.max(0, lum));
  }

  return {
    md5hash,
    filename: file.name,
    width,
    height,
    probs,
    sourceType: 'png',
    isSimulated: false,
  };
}
