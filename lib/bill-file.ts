/**
 * Which files count as a supplier bill: PDFs and photos. Pure rules, shared by the Telegram bot
 * and both email readers so they accept the same files.
 */
export const MAX_FILE_BYTES = 15 * 1024 * 1024;

/** Pictures in an email below this size are logos and icons in a signature, not a photo of a bill. */
export const MIN_EMAIL_PHOTO_BYTES = 25 * 1024;

/** At most this many files are read from one email. */
export const MAX_FILES_PER_EMAIL = 5;

const PHOTO_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
};

export type BillFile = { kind: "pdf" } | { kind: "image"; mime: string };

/** The kind of bill a file can be, from its type or, when the type is missing or general, its name. */
export function billFile(mimeType: string | null | undefined, fileName: string | null | undefined): BillFile | null {
  const mime = (mimeType ?? "").toLowerCase().split(";")[0].trim();
  const ext = (fileName ?? "").toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  if (mime === "application/pdf" || ext === "pdf") return { kind: "pdf" };
  if (Object.values(PHOTO_TYPES).includes(mime)) return { kind: "image", mime };
  if (mime === "image/jpg") return { kind: "image", mime: "image/jpeg" };
  if ((!mime || mime === "application/octet-stream") && PHOTO_TYPES[ext]) return { kind: "image", mime: PHOTO_TYPES[ext] };
  return null;
}

/**
 * The same for an email attachment, which also has to be a sensible size. A photo placed inside the
 * text (as phone mail apps do) counts too; only its size separates it from a logo.
 */
export function emailBillFile(mimeType: string | null | undefined, fileName: string | null | undefined, size: number): BillFile | null {
  if (size > MAX_FILE_BYTES) return null;
  const file = billFile(mimeType, fileName);
  return file?.kind === "image" && size < MIN_EMAIL_PHOTO_BYTES ? null : file;
}
