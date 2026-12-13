import MediaExplorer from "@/components/dashboard/MediaExplorer";
import { getMediaLibrary } from "@/lib/media-library";

export default async function DashboardPage() {
  const { files, warnings } = await getMediaLibrary();
  const count = (kind: string) => files.filter((file) => file.kind === kind).length;

  return (
    <div>
      <h1 className="font-serif text-2xl font-semibold text-cream">
        Welcome back
      </h1>
      <p className="mb-5 mt-1.5 text-sm text-cream/50">
        All website media: {count("image")} images, {count("video")} videos and{" "}
        {count("pdf")} PDFs. Downloads are the original stored files.
      </p>
      {warnings.length > 0 && (
        <p className="mb-4 rounded-lg border border-amber-400/30 bg-amber-400/10 px-4 py-2.5 text-xs text-amber-200">
          Some media may be missing. These tables could not be read:{" "}
          {warnings.join(", ")}.
        </p>
      )}
      <MediaExplorer files={files} />
    </div>
  );
}
