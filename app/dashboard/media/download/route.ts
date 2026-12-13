import { NextResponse, type NextRequest } from "next/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2Client, r2Bucket } from "@/lib/r2";
import { createClient } from "@/lib/supabase/server";

/**
 * Browsers ignore <a download> for files on another host, so remote media is
 * downloaded through here. The bytes are the stored original: no resizing or
 * re-encoding happens anywhere on the way.
 */

function disposition(name: string) {
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

function hostOf(value: string | undefined): string | null {
  try {
    return value ? new URL(value).host : null;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const raw = request.nextUrl.searchParams.get("url") ?? "";
  const name =
    (request.nextUrl.searchParams.get("name") ?? "").replace(/[\r\n\\/]+/g, " ").trim() ||
    "download";

  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return NextResponse.json({ error: "Invalid file link." }, { status: 400 });
  }
  if (target.protocol !== "https:") {
    return NextResponse.json({ error: "Invalid file link." }, { status: 400 });
  }

  // R2: a short-lived signed link, so large videos bypass the server entirely.
  const r2Public = process.env.R2_PUBLIC_URL?.replace(/\/+$/, "");
  if (r2Public && target.href.startsWith(`${r2Public}/`)) {
    const rest = target.href.slice(r2Public.length + 1).split(/[?#]/)[0];
    const signed = await getSignedUrl(
      getR2Client(),
      new GetObjectCommand({
        Bucket: r2Bucket(),
        Key: decodeURIComponent(rest),
        ResponseContentDisposition: disposition(name),
      }),
      { expiresIn: 600 },
    );
    return NextResponse.redirect(signed);
  }

  // Older uploads in Supabase Storage support ?download= natively.
  if (
    target.host === hostOf(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    target.pathname.startsWith("/storage/v1/object/public/")
  ) {
    target.searchParams.set("download", name);
    return NextResponse.redirect(target);
  }

  // Only known media hosts are fetched, so this can't be used as an open proxy.
  const isUnsplash = target.host === "images.unsplash.com";
  if (!isUnsplash && !target.host.endsWith(".r2.dev")) {
    return NextResponse.json({ error: "Unknown file host." }, { status: 400 });
  }
  // Without the resize/quality query Unsplash serves the original.
  if (isUnsplash) target.search = "";

  const upstream = await fetch(target, { redirect: "error", cache: "no-store" });
  if (!upstream.ok || !upstream.body) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }

  return new NextResponse(upstream.body, {
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "application/octet-stream",
      "Content-Disposition": disposition(name),
      "Cache-Control": "private, no-store",
    },
  });
}
