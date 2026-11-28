/**
 * Utility to resolve enclosure URLs.
 * Resolves student photos, documents, and identity enclosures
 * to the appropriate URL path.
 */

export interface EnclosureUrlOptions {
  download?: boolean;
  scope?: "temp";
}

export function getEnclosureUrl(
  filePath?: string | null,
  options?: EnclosureUrlOptions
): string {
  if (!filePath || typeof filePath !== "string") {
    return "";
  }

  const trimmed = filePath.trim();
  if (!trimmed) {
    return "";
  }

  // If already an absolute external URL or data URI / blob URI
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:")
  ) {
    return trimmed;
  }

  // Build base URL
  let baseUrl: string;
  if (trimmed.startsWith("/api/enclosures/")) {
    baseUrl = trimmed;
  } else if (trimmed.startsWith("/uploads/")) {
    baseUrl = trimmed;
  } else {
    const cleanFilename = trimmed.replace(/^[\/\\]+/, "");
    baseUrl = `/api/enclosures/${encodeURIComponent(cleanFilename)}`;
  }

  const params = new URLSearchParams();
  if (options?.scope === "temp") params.set("scope", "temp");
  if (options?.download) params.set("download", "1");

  const qs = params.toString();
  if (!qs) return baseUrl;
  return baseUrl.includes("?") ? `${baseUrl}&${qs}` : `${baseUrl}?${qs}`;
}
