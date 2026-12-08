import { useState } from "react";
import { countTickCollisions, endTickOf, formatVersion, writeEmotecraft } from "./lib/emotecraft";
import type { Animation, Loop } from "./lib/geckolib";

const LOOP_LABELS: Record<Loop, string> = { once: "Play once", loop: "Loop", hold: "Hold last frame" };

const inputClass =
  "mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500";

interface Props {
  animation: Animation;
  fileName: string;
  onRemove: () => void;
}

function download(bytes: Uint8Array<ArrayBuffer>, name: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AnimationCard({ animation, fileName, onRemove }: Props) {
  const [name, setName] = useState(animation.name);
  const [author, setAuthor] = useState("");
  const [description, setDescription] = useState("");
  const [loop, setLoop] = useState(animation.loop);
  const [icon, setIcon] = useState<Uint8Array>();
  const [error, setError] = useState("");

  const collisions = countTickCollisions(animation);
  const warnings = collisions
    ? [...animation.warnings, `${collisions} keyframe(s) share a game tick (20 per second) with another one.`]
    : animation.warnings;

  async function pickIcon(file: File | undefined) {
    setIcon(undefined);
    setError("");
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] !== 0x89 || bytes[1] !== 0x50) return setError("The icon must be a PNG image.");
    setIcon(bytes);
  }

  function convert() {
    const title = name.trim() || animation.name;
    const bytes = writeEmotecraft({ ...animation, loop }, { name: title, author, description, icon });
    download(bytes, `${title.replace(/[\\/:*?"<>|]/g, "_")}.emotecraft`);
  }

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold">{animation.name}</h2>
          <p className="text-sm text-zinc-500">
            {fileName} · {animation.length}s ({endTickOf(animation)} ticks) · {animation.bones.size} bones · format v
            {formatVersion(animation)}
          </p>
        </div>
        <button onClick={onRemove} aria-label={`Remove ${animation.name}`} className="text-zinc-500 hover:text-zinc-200">
          ✕
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {[...animation.bones.keys()].map((bone) => (
          <span key={bone} className="rounded-md bg-zinc-800 px-2 py-0.5 font-mono text-xs text-zinc-300">
            {bone}
          </span>
        ))}
      </div>

      <div className="mt-4 grid gap-3 text-xs text-zinc-400 sm:grid-cols-2">
        <label>
          Name
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Author
          <input className={inputClass} value={author} onChange={(e) => setAuthor(e.target.value)} />
        </label>
        <label>
          Description
          <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label>
          Playback
          <select className={inputClass} value={loop} onChange={(e) => setLoop(e.target.value as Loop)}>
            {Object.entries(LOOP_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="sm:col-span-2">
          Icon (optional PNG)
          <input
            type="file"
            accept="image/png"
            className={`${inputClass} file:mr-3 file:rounded file:border-0 file:bg-zinc-800 file:px-2 file:text-zinc-200`}
            onChange={(e) => void pickIcon(e.target.files?.[0])}
          />
        </label>
      </div>

      {warnings.length > 0 && (
        <ul className="mt-4 space-y-1 text-sm text-amber-300">
          {warnings.map((warning) => (
            <li key={warning}>⚠ {warning}</li>
          ))}
        </ul>
      )}
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}

      <button
        onClick={convert}
        className="mt-5 w-full rounded-xl bg-emerald-500 py-2.5 font-semibold text-emerald-950 transition hover:bg-emerald-400"
      >
        Download .emotecraft
      </button>
    </section>
  );
}
