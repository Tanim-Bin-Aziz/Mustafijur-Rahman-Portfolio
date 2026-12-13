import { readdir } from "node:fs/promises";
import path from "node:path";
import { createClient } from "./supabase/server";

/**
 * Every image, video and PDF the website uses, arranged as folders for the
 * dashboard file explorer. Reads the tables directly (not the public getters)
 * so static fallback content never shows up as if it were stored data.
 */

export type MediaKind = "image" | "video" | "pdf";

export interface MediaFile {
  id: string;
  /** File name including extension, unique inside its folder. */
  name: string;
  url: string;
  kind: MediaKind;
  /** Folder path from the library root. */
  folder: string[];
  /** ISO timestamp of the database row, empty for site files. */
  date: string;
}

export interface MediaLibrary {
  files: MediaFile[];
  /** Tables that could not be read, so the list may be incomplete. */
  warnings: string[];
}

type Row = Record<string, unknown>;

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|svg|bmp|heic|tiff?)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogg|ogv|mkv|avi)$/i;
const PDF_EXT = /\.pdf$/i;
const PAGE_SIZE = 1000;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function urlPath(url: string): string {
  return url.split(/[?#]/)[0];
}

/** Extension wins; `hint` covers extension-less links such as Unsplash. */
function detectKind(url: string, hint?: MediaKind): MediaKind | null {
  const clean = urlPath(url);
  if (IMAGE_EXT.test(clean)) return "image";
  if (VIDEO_EXT.test(clean)) return "video";
  if (PDF_EXT.test(clean)) return "pdf";
  if (/\.[a-z0-9]{2,5}$/i.test(clean.split("/").pop() ?? "")) return null;
  return hint ?? null;
}

function safeSegment(value: string, fallback: string): string {
  const cleaned = value
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || fallback;
}

function fileNameFor(label: string, url: string, kind: MediaKind): string {
  let last = urlPath(url).split("/").pop() ?? "";
  try {
    last = decodeURIComponent(last);
  } catch {
    // keep the raw segment
  }

  const ext =
    last.match(IMAGE_EXT)?.[0] ??
    last.match(VIDEO_EXT)?.[0] ??
    last.match(PDF_EXT)?.[0] ??
    { image: ".jpg", video: ".mp4", pdf: ".pdf" }[kind];

  // Uploaded keys look like "<timestamp>-original-name.ext".
  const stem = label || last.replace(/\.[^.]+$/, "").replace(/^\d{10,}-/, "");

  return `${safeSegment(stem, kind)}${ext.toLowerCase()}`;
}

async function walkPublic(dir: string, parts: string[]): Promise<string[][]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const found: string[][] = [];

  for (const entry of entries) {
    const next = [...parts, entry.name];
    if (entry.isDirectory()) {
      found.push(...(await walkPublic(path.join(dir, entry.name), next)));
    } else if (detectKind(entry.name)) {
      found.push(next);
    }
  }

  return found;
}

export async function getMediaLibrary(): Promise<MediaLibrary> {
  const supabase = await createClient();
  const warnings: string[] = [];

  async function rows(table: string, orderBy = "created_at"): Promise<Row[]> {
    const all: Row[] = [];

    // PostgREST returns at most 1000 rows per request.
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from(table)
        .select("*")
        .order(orderBy, { ascending: true })
        .range(from, from + PAGE_SIZE - 1);

      if (error) {
        console.error(`media library: ${table} failed:`, error.message);
        warnings.push(table);
        return all;
      }

      all.push(...((data ?? []) as Row[]));
      if (!data || data.length < PAGE_SIZE) return all;
    }
  }

  const [
    categories,
    projects,
    projectImages,
    galleryFolders,
    galleryImages,
    showcaseImages,
    showcaseVideos,
    certificates,
    cvDocuments,
    aboutCards,
    clo3dFolders,
    clo3dVideos,
    pageVideos,
    additionalVideos,
    videoProjects,
    videoProjectVideos,
    profileRows,
    publicFiles,
  ] = await Promise.all([
    rows("categories"),
    rows("projects"),
    rows("project_images", "sort_order"),
    rows("gallery_folders"),
    rows("gallery_images"),
    rows("showcase_images", "sort_order"),
    rows("showcase_videos", "sort_order"),
    rows("certificates", "sort_order"),
    rows("cv_documents", "sort_order"),
    rows("about_cards", "sort_order"),
    rows("clo3d_folders"),
    rows("clo3d_videos"),
    rows("page_videos"),
    rows("additional_work_videos", "sort_order"),
    rows("video_projects"),
    rows("video_project_videos", "sort_order"),
    rows("profile_settings", "key"),
    walkPublic(path.join(process.cwd(), "public"), []),
  ]);

  const files: MediaFile[] = [];
  const taken = new Set<string>();

  function add(
    folder: string[],
    label: string,
    value: unknown,
    hint: MediaKind,
    date?: unknown,
  ) {
    const url = text(value);
    if (!/^(https?:\/\/|\/)/i.test(url)) return;

    const kind = detectKind(url, hint);
    if (!kind) return;

    const segments = folder.map((part) => safeSegment(part, "Untitled"));
    const base = fileNameFor(label, url, kind);
    const dot = base.lastIndexOf(".");
    let name = base;
    for (let n = 2; taken.has(`${segments.join("/")}/${name}`.toLowerCase()); n++) {
      name = `${base.slice(0, dot)} (${n})${base.slice(dot)}`;
    }

    const id = `${segments.join("/")}/${name}`;
    taken.add(id.toLowerCase());
    files.push({ id, name, url, kind, folder: segments, date: text(date) });
  }

  const byId = (list: Row[]) =>
    new Map(list.map((row) => [String(row.id), row]));

  // Portfolio: Category / Project
  const categoryById = byId(categories);
  const projectById = byId(projects);
  const projectFolder = (project: Row) => [
    "Portfolio Projects",
    text(categoryById.get(String(project.category_id))?.title) || "Uncategorised",
    text(project.title) || "Untitled",
  ];

  for (const c of categories) {
    add(["Portfolio Projects", text(c.title)], `${text(c.title)} cover`, c.cover, "image", c.created_at);
  }
  for (const p of projects) {
    add(projectFolder(p), "Cover", p.cover, "image", p.created_at);
    add(projectFolder(p), text(p.title), p.pdf_url, "pdf", p.created_at);
  }
  for (const image of projectImages) {
    const project = projectById.get(String(image.project_id));
    if (project) {
      add(projectFolder(project), "", image.image_url, "image", image.created_at);
    }
  }

  // Picture gallery
  const galleryFolderById = byId(galleryFolders);
  for (const image of galleryImages) {
    const folder = text(galleryFolderById.get(String(image.folder_id))?.name);
    add(["Picture Gallery", folder || "Unsorted"], text(image.title), image.image_url, "image", image.created_at);
  }

  // Showcase
  for (const s of showcaseImages) {
    const title = text(s.title);
    add(["Showcase", "Images"], title, s.image_url, "image", s.created_at);
    add(["Showcase", "Thumbnails"], title, s.thumbnail_url, "image", s.created_at);
    add(["Showcase", "Videos"], title, s.video_url, "video", s.created_at);
  }
  for (const s of showcaseVideos) {
    add(["Showcase", "Videos"], text(s.label), s.video_url, "video", s.created_at);
  }

  // Certificates, CVs and About cards
  for (const c of certificates) {
    add(["Certificates"], text(c.title), c.file_url, "image", c.created_at);
  }
  for (const c of cvDocuments) {
    add(["CV"], text(c.title), c.file_url, "pdf", c.created_at);
  }
  for (const a of aboutCards) {
    add(["About Cards"], text(a.title), a.cover, "image", a.created_at);
  }

  // Videos
  const clo3dFolderById = byId(clo3dFolders);
  for (const v of clo3dVideos) {
    const folder = text(clo3dFolderById.get(String(v.folder_id))?.name);
    add(["Videos", "CLO 3D", ...(folder ? [folder] : [])], text(v.title), v.video_url, "video", v.created_at);
  }
  for (const v of pageVideos) {
    const title = text(v.title);
    add(["Videos", "Page Videos"], title, v.video_url, "video", v.created_at);
    add(["Videos", "Page Videos", "Covers"], title, v.cover, "image", v.created_at);
  }
  for (const v of additionalVideos) {
    add(["Videos", "Additional Work"], text(v.title), v.video_url, "video", v.created_at);
  }
  const videoProjectById = byId(videoProjects);
  for (const p of videoProjects) {
    add(["Videos", "Video Projects", text(p.title)], "Cover", p.cover, "image", p.created_at);
  }
  for (const v of videoProjectVideos) {
    const project = videoProjectById.get(String(v.project_id));
    add(["Videos", "Video Projects", text(project?.title)], text(v.title), v.video_url, "video", v.created_at);
  }

  // Profile: one JSON document with media links at any depth.
  function scan(value: unknown, label: string, date: unknown) {
    if (typeof value === "string") {
      if ([IMAGE_EXT, VIDEO_EXT, PDF_EXT].some((ext) => ext.test(urlPath(value)))) {
        add(["Profile"], "", value, "image", date);
      } else if (label === "avatar") {
        add(["Profile"], "Avatar", value, "image", date);
      }
    } else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) scan(child, key, date);
    }
  }
  for (const row of profileRows) scan(row.data, "", row.updated_at);

  // Files shipped with the website itself (public/), keeping their folders.
  for (const parts of publicFiles) {
    const name = parts[parts.length - 1];
    add(
      ["Website Files", ...parts.slice(0, -1)],
      name.replace(/\.[^.]+$/, ""),
      `/${parts.map(encodeURIComponent).join("/")}`,
      "image",
    );
  }

  return { files, warnings };
}
