import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_TYPES: Record<string, { ext: string; magic: number[][] }> = {
  'application/pdf': {
    ext: '.pdf',
    magic: [[0x25, 0x50, 0x44, 0x46]], // %PDF
  },
  'image/png': {
    ext: '.png',
    magic: [[0x89, 0x50, 0x4e, 0x47]],
  },
  'image/jpeg': {
    ext: '.jpg',
    magic: [[0xff, 0xd8, 0xff]],
  },
};

export interface ValidatedUploadInput {
  fileName: string;
  mimeType: string;
  base64Data: string;
}

export interface StoredUpload {
  safeOriginalName: string;
  mimeType: string;
  sizeBytes: number;
  relativePath: string;
}

export function ensureUploadsDir(): void {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function matchesMagicBytes(buf: Buffer, signatures: number[][]): boolean {
  return signatures.some((sig) =>
    sig.every((byte, idx) => buf.length > idx && buf[idx] === byte)
  );
}

export function saveValidatedUpload(
  subFolder: 'admissions' | 'receipts' | 'notices',
  input: ValidatedUploadInput
): StoredUpload {
  ensureUploadsDir();
  const typeRule = ALLOWED_TYPES[input.mimeType];
  if (!typeRule) {
    throw new Error('Unsupported file type. Only PDF, PNG, and JPEG files are allowed.');
  }
  if (!input.base64Data || typeof input.base64Data !== 'string') {
    throw new Error('Missing file payload.');
  }

  const stripped = input.base64Data.includes(',')
    ? input.base64Data.split(',')[1]
    : input.base64Data;
  const buffer = Buffer.from(stripped, 'base64');

  if (buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('File exceeds the 5 MB maximum upload limit.');
  }
  if (!matchesMagicBytes(buffer, typeRule.magic)) {
    throw new Error('File content does not match the declared file format.');
  }

  const folderPath = path.resolve(UPLOADS_DIR, subFolder);
  if (!folderPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid upload target directory.');
  }
  if (!fs.existsSync(folderPath)) {
    fs.mkdirSync(folderPath, { recursive: true });
  }

  const sanitizedBase = path
    .basename(input.fileName || 'document')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 60);
  const uniqueName = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}_${sanitizedBase.replace(/\.[^.]+$/, '')}${typeRule.ext}`;
  const targetPath = path.resolve(folderPath, uniqueName);
  if (!targetPath.startsWith(folderPath + path.sep)) {
    throw new Error('Path traversal check failed.');
  }

  fs.writeFileSync(targetPath, buffer);
  return {
    safeOriginalName: sanitizedBase,
    mimeType: input.mimeType,
    sizeBytes: buffer.length,
    relativePath: `${subFolder}/${uniqueName}`,
  };
}

export function resolveSafeUploadPath(relativePath: string): string | null {
  const cleaned = relativePath.replace(/^\/+/, '');
  const resolved = path.resolve(UPLOADS_DIR, cleaned);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return resolved;
}
