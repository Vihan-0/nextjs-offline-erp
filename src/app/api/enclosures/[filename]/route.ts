import { NextRequest, NextResponse } from "next/server";
import path from "path";
import fs from "fs/promises";
import { verifyDirectorSession } from "@/actions/auth";

const MIME_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
};

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  try {
    // 1. Resolve and sanitize target filename (prevent directory traversal)
    const { filename } = await context.params;
    if (!filename) {
      return NextResponse.json({ error: "Filename parameter is required." }, { status: 400 });
    }

    const decodedFilename = decodeURIComponent(filename);
    const cleanFilename = path.basename(decodedFilename);

    if (cleanFilename.includes("..") || cleanFilename.includes("/") || cleanFilename.includes("\\")) {
      return NextResponse.json({ error: "Invalid filename path." }, { status: 400 });
    }

    const scope = request.nextUrl.searchParams.get("scope");
    const forceDownload = request.nextUrl.searchParams.get("download") === "1";

    let finalFilePath = "";
    let fileFound = false;

    if (scope === "temp") {
      // Staged Maker-Checker temp files are strictly Director-only
      const isDirector = await verifyDirectorSession();
      if (!isDirector) {
        return NextResponse.json(
          { error: "Unauthorized. Director session required to preview staged enclosures." },
          { status: 401 }
        );
      }

      const tempFilePath = path.join(process.cwd(), "storage", "enclosures", "temp", cleanFilename);
      try {
        await fs.access(tempFilePath);
        finalFilePath = tempFilePath;
        fileFound = true;
      } catch {
        fileFound = false;
      }
    } else {
      // Standard localhost production enclosures (accessible to offline school staff without login)
      const primaryStorageDir = path.join(process.cwd(), "storage", "enclosures");
      const primaryFilePath = path.join(primaryStorageDir, cleanFilename);
      finalFilePath = primaryFilePath;

      try {
        await fs.access(primaryFilePath);
        fileFound = true;
      } catch {
        // Fallback check in legacy public/uploads directory
        const legacyStorageDir = path.join(process.cwd(), "public", "uploads");
        const legacyFilePath = path.join(legacyStorageDir, cleanFilename);

        try {
          await fs.access(legacyFilePath);
          finalFilePath = legacyFilePath;
          fileFound = true;
        } catch {
          fileFound = false;
        }
      }
    }

    if (!fileFound) {
      return NextResponse.json(
        { error: `Requested enclosure "${cleanFilename}" was not found.` },
        { status: 404 }
      );
    }

    // 3. Determine content type and read file
    const ext = path.extname(cleanFilename).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";

    const fileBuffer = await fs.readFile(finalFilePath);
    const safeDownloadName = cleanFilename.replace(/["\r\n]/g, "_");

    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "Content-Length": fileBuffer.length.toString(),
      "Cache-Control": scope === "temp" ? "no-store" : "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    };

    if (forceDownload) {
      headers["Content-Disposition"] = `attachment; filename="${safeDownloadName}"`;
    }

    return new NextResponse(fileBuffer, {
      status: 200,
      headers,
    });
  } catch (error: unknown) {
    console.error("Error streaming enclosure:", error);
    return NextResponse.json(
      { error: "Internal server error reading enclosure." },
      { status: 500 }
    );
  }
}
