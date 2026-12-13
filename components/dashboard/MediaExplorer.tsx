"use client";

import { useEffect, useMemo, useState, type MouseEvent } from "react";
import Image from "next/image";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Film,
  Folder,
  HardDrive,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Play,
  Search,
  X,
} from "lucide-react";
import type { MediaFile, MediaKind } from "@/lib/media-library";

const ROOT = "Media";
const KIND_LABEL: Record<MediaKind, string> = { image: "Image", video: "Video", pdf: "PDF" };
const KIND_ICON = { image: ImageIcon, video: Film, pdf: FileText };

interface FolderNode {
  name: string;
  path: string[];
  folders: Map<string, FolderNode>;
  files: MediaFile[];
  /** Files in this folder and everything below it. */
  all: MediaFile[];
}

type SortKey = "name" | "date" | "type";

const keyOf = (path: string[]) => path.join("/");

function buildTree(files: MediaFile[]): FolderNode {
  const make = (name: string, path: string[]): FolderNode => ({
    name,
    path,
    folders: new Map(),
    files: [],
    all: [],
  });
  const root = make(ROOT, []);

  for (const file of files) {
    let node = root;
    node.all.push(file);
    for (const part of file.folder) {
      let child = node.folders.get(part);
      if (!child) {
        child = make(part, [...node.path, part]);
        node.folders.set(part, child);
      }
      child.all.push(file);
      node = child;
    }
    node.files.push(file);
  }

  return root;
}

function findNode(root: FolderNode, path: string[]): FolderNode {
  let node = root;
  for (const part of path) {
    const next = node.folders.get(part);
    if (!next) break;
    node = next;
  }
  return node;
}

function downloadHref(file: MediaFile) {
  // Same-origin site files can be saved directly.
  if (file.url.startsWith("/")) return file.url;
  return `/dashboard/media/download?url=${encodeURIComponent(file.url)}&name=${encodeURIComponent(file.name)}`;
}

async function downloadFiles(files: MediaFile[]) {
  for (const [index, file] of files.entries()) {
    // Browsers drop downloads that are fired all at once.
    if (index > 0) await new Promise((resolve) => setTimeout(resolve, 700));
    const link = document.createElement("a");
    link.href = downloadHref(file);
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
}

/** next/image only accepts the hosts listed in next.config.ts. */
function canOptimize(url: string) {
  if (url.startsWith("/")) return !url.toLowerCase().endsWith(".svg");
  return /^https:\/\/([^/]+\.)?(r2\.dev|supabase\.co|images\.unsplash\.com)\//.test(url);
}

function Thumbnail({ file, size }: { file: MediaFile; size: string }) {
  if (file.kind === "video") {
    return (
      <>
        <video
          src={`${file.url}#t=0.5`}
          preload="metadata"
          muted
          playsInline
          className="pointer-events-none h-full w-full object-cover"
        />
        <Play
          size={size === "32px" ? 12 : 22}
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 fill-white/80 text-white/80 drop-shadow"
        />
      </>
    );
  }

  if (file.kind === "pdf") {
    return (
      <span className="flex h-full w-full items-center justify-center">
        <FileText size={size === "32px" ? 18 : 52} strokeWidth={1.2} className="text-red-400" />
      </span>
    );
  }

  return canOptimize(file.url) ? (
    <Image src={file.url} alt="" fill sizes={size} className="object-cover" />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={file.url} alt="" loading="lazy" className="h-full w-full object-cover" />
  );
}

function TreeItem({
  node,
  current,
  depth,
  onOpen,
}: {
  node: FolderNode;
  current: string[];
  depth: number;
  onOpen: (path: string[]) => void;
}) {
  const key = keyOf(node.path);
  const currentKey = keyOf(current);
  const onTrail = depth === 0 || currentKey === key || currentKey.startsWith(`${key}/`);
  const [open, setOpen] = useState(onTrail);
  const active = currentKey === key;

  useEffect(() => {
    if (onTrail) setOpen(true);
  }, [onTrail]);

  return (
    <li>
      <div
        className={`flex items-center rounded-md text-[13px] ${
          active ? "bg-[#8DB355]/15 text-[#8DB355]" : "text-cream/65 hover:bg-cream/5"
        }`}
        style={{ paddingLeft: depth * 12 }}
      >
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-label={`${open ? "Collapse" : "Expand"} ${node.name}`}
          className={`p-1 ${node.folders.size ? "" : "invisible"}`}
        >
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>
        <button
          type="button"
          onClick={() => onOpen(node.path)}
          className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 pr-2 text-left"
        >
          {depth === 0 ? (
            <HardDrive size={14} className="shrink-0" />
          ) : (
            <Folder size={14} className="shrink-0 fill-amber-400/80 text-amber-400" />
          )}
          <span className="truncate">{node.name}</span>
        </button>
      </div>
      {open && node.folders.size > 0 && (
        <ul>
          {[...node.folders.values()].map((child) => (
            <TreeItem
              key={child.name}
              node={child}
              current={current}
              depth={depth + 1}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function MediaExplorer({ files }: { files: MediaFile[] }) {
  const root = useMemo(() => buildTree(files), [files]);
  const [history, setHistory] = useState<string[][]>([[]]);
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [sort, setSort] = useState<SortKey>("name");
  const [filter, setFilter] = useState<"all" | MediaKind>("all");
  const [preview, setPreview] = useState<MediaFile | null>(null);
  const [busy, setBusy] = useState(false);

  const path = history[step];
  const node = findNode(root, path);
  const search = query.trim().toLowerCase();

  // Searching looks through the current folder and all its subfolders.
  const folders = search ? [] : [...node.folders.values()];
  const visible = (search ? node.all : node.files)
    .filter((file) => filter === "all" || file.kind === filter)
    .filter((file) => !search || file.name.toLowerCase().includes(search))
    .sort((a, b) => {
      if (sort === "date") return b.date.localeCompare(a.date);
      if (sort === "type" && a.kind !== b.kind) return a.kind.localeCompare(b.kind);
      return a.name.localeCompare(b.name, undefined, { numeric: true });
    });

  const PreviewIcon = preview ? KIND_ICON[preview.kind] : ImageIcon;
  const chosen = visible.filter((file) => selected.has(file.id));
  // "Download folder" includes subfolders; while searching, only the matches.
  const inFolder = search
    ? visible
    : node.all.filter((file) => filter === "all" || file.kind === filter);

  function clearSelection() {
    setSelected(new Set());
    setAnchor(null);
  }

  function open(next: string[]) {
    setQuery("");
    clearSelection();
    if (keyOf(next) === keyOf(path)) return;
    setHistory([...history.slice(0, step + 1), next]);
    setStep(step + 1);
  }

  function travel(delta: number) {
    setStep(step + delta);
    setQuery("");
    clearSelection();
  }

  const isTouch = () => window.matchMedia("(pointer: coarse)").matches;

  function select(event: MouseEvent, file: MediaFile) {
    event.stopPropagation();
    if (isTouch()) {
      setPreview(file);
      return;
    }

    if (event.shiftKey && anchor) {
      const from = visible.findIndex((item) => item.id === anchor);
      const to = visible.findIndex((item) => item.id === file.id);
      if (from !== -1) {
        const range = visible.slice(Math.min(from, to), Math.max(from, to) + 1);
        setSelected(new Set(range.map((item) => item.id)));
        return;
      }
    }

    setAnchor(file.id);
    if (event.ctrlKey || event.metaKey) {
      const next = new Set(selected);
      if (!next.delete(file.id)) next.add(file.id);
      setSelected(next);
    } else {
      setSelected(new Set([file.id]));
    }
  }

  async function download(list: MediaFile[]) {
    if (list.length > 20 && !window.confirm(`Download ${list.length} files?`)) return;
    setBusy(true);
    try {
      await downloadFiles(list);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!preview) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreview(null);
      const move = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!move) return;
      const index = visible.findIndex((file) => file.id === preview.id);
      const next = visible[(index + move + visible.length) % visible.length];
      if (next) setPreview(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview, visible]);

  const navButton =
    "rounded-md p-1.5 text-cream/70 hover:bg-cream/10 disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent";
  const actionButton =
    "inline-flex items-center gap-1.5 rounded-md bg-[#8DB355] px-3 py-1.5 text-xs font-semibold text-bg hover:bg-[#9cc163] disabled:cursor-default disabled:opacity-40";
  const control =
    "rounded-md border border-cream/10 bg-bg px-2 py-1.5 text-xs text-cream/80 outline-none focus:border-[#8DB355]/60";

  const openProps = (run: () => void) => ({
    onDoubleClick: run,
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault();
        run();
      }
    },
  });

  return (
    <div className="flex h-[calc(100vh-13rem)] min-h-[28rem] flex-col overflow-hidden rounded-xl border border-cream/10 bg-card">
      {/* Address bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-cream/10 p-2">
        <button type="button" className={navButton} disabled={step === 0} onClick={() => travel(-1)} aria-label="Back">
          <ArrowLeft size={16} />
        </button>
        <button type="button" className={navButton} disabled={step >= history.length - 1} onClick={() => travel(1)} aria-label="Forward">
          <ArrowRight size={16} />
        </button>
        <button type="button" className={navButton} disabled={path.length === 0} onClick={() => open(path.slice(0, -1))} aria-label="Up one folder">
          <ArrowUp size={16} />
        </button>

        <nav aria-label="Current folder" className="flex min-w-48 flex-1 items-center overflow-x-auto whitespace-nowrap rounded-md border border-cream/10 bg-bg px-2 py-1 text-xs">
          {[ROOT, ...path].map((part, index) => (
            <span key={index} className="flex items-center">
              {index > 0 && <ChevronRight size={12} className="mx-0.5 text-cream/30" />}
              <button type="button" onClick={() => open(path.slice(0, index))} className="rounded px-1.5 py-0.5 text-cream/75 hover:bg-cream/10">
                {part}
              </button>
            </span>
          ))}
        </nav>

        <label className="relative">
          <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-cream/35" />
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              clearSelection();
            }}
            placeholder={`Search ${node.name}`}
            className={`${control} w-48 pl-7`}
          />
        </label>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-cream/10 p-2">
        <button type="button" className={actionButton} disabled={busy || chosen.length === 0} onClick={() => download(chosen)}>
          <Download size={13} />
          Download selected{chosen.length > 0 ? ` (${chosen.length})` : ""}
        </button>
        <button type="button" className={actionButton} disabled={busy || inFolder.length === 0} onClick={() => download(inFolder)}>
          <Download size={13} />
          {search ? "Download results" : "Download folder"} ({inFolder.length})
        </button>

        <div className="ml-auto flex items-center gap-2">
          <select value={filter} onChange={(e) => { setFilter(e.target.value as typeof filter); clearSelection(); }} className={control} aria-label="File type">
            <option value="all">All files</option>
            <option value="image">Images only</option>
            <option value="video">Videos only</option>
            <option value="pdf">PDFs only</option>
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className={control} aria-label="Sort by">
            <option value="name">Sort: Name</option>
            <option value="date">Sort: Newest</option>
            <option value="type">Sort: Type</option>
          </select>
          <button type="button" onClick={() => setView("grid")} className={`${navButton} ${view === "grid" ? "bg-cream/10" : ""}`} aria-label="Large icons" aria-pressed={view === "grid"}>
            <LayoutGrid size={15} />
          </button>
          <button type="button" onClick={() => setView("list")} className={`${navButton} ${view === "list" ? "bg-cream/10" : ""}`} aria-label="Details" aria-pressed={view === "list"}>
            <List size={15} />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-52 shrink-0 overflow-auto border-r border-cream/10 p-2 lg:block">
          <ul>
            <TreeItem node={root} current={path} depth={0} onOpen={open} />
          </ul>
        </aside>

        <div className="min-w-0 flex-1 select-none overflow-auto p-3" onClick={clearSelection}>
          {folders.length === 0 && visible.length === 0 ? (
            <p className="py-16 text-center text-sm text-cream/40">
              {search ? "No files match your search." : "This folder is empty."}
            </p>
          ) : view === "grid" ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2">
              {folders.map((folder) => (
                <button
                  key={folder.name}
                  type="button"
                  {...openProps(() => open(folder.path))}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (isTouch()) open(folder.path);
                  }}
                  className="flex flex-col items-center gap-1 rounded-lg border border-transparent p-2 hover:border-cream/15 hover:bg-cream/5 focus:border-[#8DB355]/50 focus:bg-[#8DB355]/10 focus:outline-none"
                >
                  <Folder size={64} strokeWidth={1} className="fill-amber-400/80 text-amber-300" />
                  <span className="line-clamp-2 break-all text-center text-xs text-cream">{folder.name}</span>
                  <span className="text-[10px] text-cream/35">
                    {folder.all.length} {folder.all.length === 1 ? "file" : "files"}
                  </span>
                </button>
              ))}
              {visible.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  title={[...file.folder, file.name].join("/")}
                  {...openProps(() => setPreview(file))}
                  onClick={(event) => select(event, file)}
                  className={`flex flex-col gap-1.5 rounded-lg border p-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#8DB355] ${
                    selected.has(file.id)
                      ? "border-[#8DB355]/70 bg-[#8DB355]/15"
                      : "border-transparent hover:border-cream/15 hover:bg-cream/5"
                  }`}
                >
                  <span className="relative block aspect-square w-full overflow-hidden rounded-md bg-black/30">
                    <Thumbnail file={file} size="180px" />
                  </span>
                  <span className="line-clamp-2 break-all text-center text-xs text-cream">{file.name}</span>
                </button>
              ))}
            </div>
          ) : (
            <table className="w-full table-fixed text-left text-xs">
              <thead className="text-cream/40">
                <tr className="border-b border-cream/10">
                  <th className="px-2 py-1.5 font-medium">Name</th>
                  <th className="hidden w-28 px-2 py-1.5 font-medium sm:table-cell">Date added</th>
                  <th className="hidden w-24 px-2 py-1.5 font-medium sm:table-cell">Type</th>
                  <th className="w-12" />
                </tr>
              </thead>
              <tbody>
                {folders.map((folder) => (
                  <tr
                    key={folder.name}
                    tabIndex={0}
                    {...openProps(() => open(folder.path))}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (isTouch()) open(folder.path);
                    }}
                    className="cursor-default hover:bg-cream/5 focus:bg-[#8DB355]/10 focus:outline-none"
                  >
                    <td className="px-2 py-1.5">
                      <span className="flex items-center gap-2 text-cream">
                        <Folder size={20} className="mx-1.5 shrink-0 fill-amber-400/80 text-amber-300" />
                        <span className="truncate">{folder.name}</span>
                      </span>
                    </td>
                    <td className="hidden sm:table-cell" />
                    <td className="hidden px-2 text-cream/45 sm:table-cell">File folder</td>
                    <td />
                  </tr>
                ))}
                {visible.map((file) => (
                  <tr
                    key={file.id}
                    tabIndex={0}
                    {...openProps(() => setPreview(file))}
                    onClick={(event) => select(event, file)}
                    className={`cursor-default focus:outline-none focus-visible:ring-1 focus-visible:ring-[#8DB355] ${
                      selected.has(file.id) ? "bg-[#8DB355]/15" : "hover:bg-cream/5"
                    }`}
                  >
                    <td className="px-2 py-1">
                      <span className="flex items-center gap-2 text-cream">
                        <span className="relative h-8 w-8 shrink-0 overflow-hidden rounded bg-black/30">
                          <Thumbnail file={file} size="32px" />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate">{file.name}</span>
                          {search && <span className="block truncate text-[10px] text-cream/35">{file.folder.join(" / ")}</span>}
                        </span>
                      </span>
                    </td>
                    <td className="hidden px-2 text-cream/45 sm:table-cell">{file.date.slice(0, 10) || "—"}</td>
                    <td className="hidden px-2 text-cream/45 sm:table-cell">{KIND_LABEL[file.kind]}</td>
                    <td className="px-2">
                      <button
                        type="button"
                        aria-label={`Download ${file.name}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          download([file]);
                        }}
                        onDoubleClick={(event) => event.stopPropagation()}
                        className="rounded p-1.5 text-cream/60 hover:bg-cream/10 hover:text-[#8DB355]"
                      >
                        <Download size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Status bar */}
      <div className="flex gap-4 border-t border-cream/10 px-3 py-1.5 text-[11px] text-cream/40">
        <span>{folders.length + visible.length} items</span>
        {chosen.length > 0 && <span>{chosen.length} selected</span>}
        {busy && <span className="text-[#8DB355]">Starting downloads…</span>}
        <span className="ml-auto hidden sm:inline">Double-click to open · Ctrl or Shift + click to select several</span>
      </div>

      {preview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={preview.name}
          className="fixed inset-0 z-[100] flex flex-col bg-black/90 p-4"
          onClick={() => setPreview(null)}
        >
          <div className="flex items-center gap-3" onClick={(event) => event.stopPropagation()}>
            <PreviewIcon size={16} />
            <p className="min-w-0 flex-1 truncate text-sm text-cream">{preview.name}</p>
            <button type="button" className={actionButton} onClick={() => download([preview])}>
              <Download size={13} />
              Download original
            </button>
            <button type="button" className={navButton} onClick={() => setPreview(null)} aria-label="Close preview">
              <X size={18} />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center pt-4">
            {preview.kind === "pdf" ? (
              // Opened in a tab: X-Frame-Options blocks framing the site's own PDFs.
              <a
                href={preview.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => event.stopPropagation()}
                className="flex flex-col items-center gap-3 rounded-xl border border-cream/15 bg-card px-10 py-8 text-sm text-cream hover:border-[#8DB355]/60"
              >
                <FileText size={72} strokeWidth={1} className="text-red-400" />
                <span className="inline-flex items-center gap-1.5">
                  Open PDF <ExternalLink size={14} />
                </span>
              </a>
            ) : preview.kind === "video" ? (
              <video key={preview.id} src={preview.url} controls autoPlay className="max-h-full max-w-full" onClick={(event) => event.stopPropagation()} />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- show the untouched original
              <img src={preview.url} alt={preview.name} className="max-h-full max-w-full object-contain" onClick={(event) => event.stopPropagation()} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
