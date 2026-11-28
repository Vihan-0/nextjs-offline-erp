import crypto from "crypto";
import fs from "fs/promises";
import path from "path";

export const MAX_ENCLOSURE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const DOCUMENT_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".pdf"]);

const IMAGE_MIMES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const DOCUMENT_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

export interface SaveEnclosureOptions {
  /** "production" writes to storage/enclosures/, "temp" writes to storage/enclosures/temp/ */
  scope?: "production" | "temp";
  /** Allow PDF files in addition to images (default: true) */
  allowPdf?: boolean;
  /** Human-friendly label for validation error messages */
  fieldLabel?: string;
}

/**
 * Inspects file magic bytes to verify the binary header actually matches JPEG, PNG, WEBP, or PDF.
 */
function hasValidMagicSignature(buffer: Buffer, ext: string): boolean {
  if (buffer.length < 4) return false;

  switch (ext) {
    case ".jpg":
    case ".jpeg":
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case ".png":
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    case ".webp":
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
        buffer.subarray(8, 12).toString("ascii") === "WEBP"
      );
    case ".pdf":
      return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
    default:
      return false;
  }
}

export function getEnclosuresDir(scope: "production" | "temp" = "production"): string {
  return scope === "temp"
    ? path.join(process.cwd(), "storage", "enclosures", "temp")
    : path.join(process.cwd(), "storage", "enclosures");
}

/**
 * Validates and persists an uploaded enclosure file to offline local storage.
 * - Returns `null` when no file was uploaded (empty slot).
 * - Throws an explicit Error if the file violates size, extension, MIME, or magic-byte rules,
 *   or if writing to disk fails.
 */
export async function saveEnclosureFile(
  file: unknown,
  options: SaveEnclosureOptions = {}
): Promise<string | null> {
  if (!file || typeof file === "string" || !(file instanceof Blob) || file.size === 0) {
    return null;
  }

  const scope = options.scope ?? "production";
  const allowPdf = options.allowPdf ?? true;
  const label = options.fieldLabel ?? "Uploaded file";

  if (file.size > MAX_ENCLOSURE_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
    throw new Error(`${label} is too large (${sizeMb} MB). Maximum allowed file size is 5 MB.`);
  }

  const rawName = (file as { name?: string }).name || "enclosure";
  const baseName = path.basename(rawName);
  const ext = path.extname(baseName).toLowerCase();

  const allowedExts = allowPdf ? DOCUMENT_EXTENSIONS : IMAGE_EXTENSIONS;
  const allowedMimes = allowPdf ? DOCUMENT_MIMES : IMAGE_MIMES;

  if (!ext || !allowedExts.has(ext)) {
    const allowedText = allowPdf ? "JPG, PNG, WEBP, or PDF" : "JPG, PNG, or WEBP";
    throw new Error(`${label} has an unsupported file type ("${ext || "unknown"}"). Allowed: ${allowedText}.`);
  }

  const mime = (file.type || "").toLowerCase().trim();
  if (mime && !allowedMimes.has(mime)) {
    const allowedText = allowPdf ? "JPG, PNG, WEBP, or PDF" : "JPG, PNG, or WEBP";
    throw new Error(`${label} has an unsupported MIME type ("${mime}"). Allowed: ${allowedText}.`);
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (buffer.length > MAX_ENCLOSURE_SIZE_BYTES) {
    throw new Error(`${label} exceeds the 5 MB file size limit.`);
  }

  if (!hasValidMagicSignature(buffer, ext)) {
    throw new Error(
      `${label} failed integrity verification — file contents do not match its "${ext}" extension.`
    );
  }

  const targetDir = getEnclosuresDir(scope);
  await fs.mkdir(targetDir, { recursive: true });

  const stem = path
    .basename(baseName, ext)
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 64) || "enclosure";

  const uniqueToken = crypto.randomUUID().slice(0, 8);
  const filename = `${Date.now()}-${uniqueToken}-${stem}${ext}`;
  const fullPath = path.join(targetDir, filename);

  await fs.writeFile(fullPath, buffer);
  return filename;
}

/**
 * Moves a staged enclosure file from `storage/enclosures/temp/` into `storage/enclosures/`.
 * Guarantees destination directory creation and throws on failure instead of silently returning null.
 */
export async function moveTempEnclosureToProduction(tempFilename: string): Promise<string> {
  const cleanFilename = path.basename(tempFilename || "").trim();
  if (!cleanFilename || cleanFilename.includes("..") || cleanFilename.includes("/") || cleanFilename.includes("\\")) {
    throw new Error(`Invalid staged enclosure filename: "${tempFilename}"`);
  }

  const tempDir = getEnclosuresDir("temp");
  const prodDir = getEnclosuresDir("production");
  await fs.mkdir(prodDir, { recursive: true });

  const srcPath = path.join(tempDir, cleanFilename);
  const destPath = path.join(prodDir, cleanFilename);

  try {
    await fs.rename(srcPath, destPath);
    return cleanFilename;
  } catch (renameErr: unknown) {
    const code = (renameErr as NodeJS.ErrnoException)?.code;

    // Cross-device link fallback (EXDEV): copy then unlink
    if (code === "EXDEV") {
      await fs.copyFile(srcPath, destPath);
      await fs.unlink(srcPath);
      return cleanFilename;
    }

    // If source was already moved in an earlier retry, verify destination exists
    if (code === "ENOENT") {
      try {
        await fs.access(destPath);
        return cleanFilename;
      } catch {
        throw new Error(
          `Staged enclosure file "${cleanFilename}" could not be found in temp storage and cannot be approved.`
        );
      }
    }

    throw new Error(
      `Failed to promote staged enclosure "${cleanFilename}" to production storage: ${
        renameErr instanceof Error ? renameErr.message : String(renameErr)
      }`
    );
  }
}

/**
 * Safely deletes a staged temp file from `storage/enclosures/temp/` (used on edit rejection).
 */
export async function deleteTempEnclosure(tempFilename: string): Promise<void> {
  const cleanFilename = path.basename(tempFilename || "").trim();
  if (!cleanFilename || cleanFilename.includes("..")) return;

  const filePath = path.join(getEnclosuresDir("temp"), cleanFilename);
  try {
    await fs.unlink(filePath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== "ENOENT") {
      console.warn(`Could not delete temp enclosure "${cleanFilename}":`, err);
    }
  }
}
