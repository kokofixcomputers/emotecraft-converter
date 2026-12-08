import { useState, type DragEvent } from "react";
import example from "./example.json";
import { AnimationCard } from "./AnimationCard";
import { parseGeckoLib, type Animation } from "./lib/geckolib";

interface Loaded {
  id: number;
  fileName: string;
  animations: Animation[];
}

let nextId = 0;

export default function App() {
  const [loaded, setLoaded] = useState<Loaded[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [pasted, setPasted] = useState("");

  function load(sources: { fileName: string; text: string }[]) {
    const ok: Loaded[] = [];
    const failed: string[] = [];
    for (const { fileName, text } of sources) {
      try {
        ok.push({ id: nextId++, fileName, animations: parseGeckoLib(text) });
      } catch (e) {
        failed.push(`${fileName}: ${(e as Error).message}`);
      }
    }
    setLoaded((current) => [...ok, ...current]);
    setErrors(failed);
    return failed.length === 0;
  }

  async function loadFiles(files: FileList | null) {
    if (!files?.length) return;
    load(await Promise.all([...files].map(async (f) => ({ fileName: f.name, text: await f.text() }))));
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    void loadFiles(event.dataTransfer.files);
  }

  return (
    <main
      className="mx-auto max-w-3xl px-5 py-14"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <header className="mb-10 text-center">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
          JSON <span className="text-zinc-600">→</span> <span className="text-emerald-400">.emotecraft</span>
        </h1>
        <p className="mt-3 text-zinc-400">
          Convert Blockbench / GeckoLib animations into Emotecraft emotes. Everything stays in your browser.
        </p>
      </header>

      <label
        className={`flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-6 py-12 text-center transition focus-within:border-emerald-400 ${
          dragging ? "border-emerald-400 bg-emerald-400/10" : "border-zinc-700 bg-zinc-900/50 hover:border-zinc-500"
        }`}
      >
        <span className="text-lg font-medium">Drop .json files here</span>
        <span className="text-sm text-zinc-500">or click to browse</span>
        <input
          type="file"
          accept=".json,application/json"
          multiple
          className="sr-only"
          onChange={(e) => {
            void loadFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </label>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-3 text-sm">
        <details className="min-w-0 flex-1">
          <summary className="cursor-pointer text-zinc-400 hover:text-zinc-200">Paste JSON instead</summary>
          <textarea
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            rows={8}
            spellCheck={false}
            placeholder='{ "format_version": "1.8.0", "animations": { … } }'
            className="mt-3 w-full rounded-xl border border-zinc-800 bg-zinc-900 p-3 font-mono text-xs outline-none focus:border-emerald-500"
          />
          <button
            disabled={!pasted.trim()}
            onClick={() => load([{ fileName: "pasted.json", text: pasted }]) && setPasted("")}
            className="mt-2 rounded-lg bg-zinc-800 px-4 py-2 font-medium hover:bg-zinc-700 disabled:opacity-40"
          >
            Load pasted JSON
          </button>
        </details>
        <button
          onClick={() => load([{ fileName: "upsidedown.json", text: JSON.stringify(example) }])}
          className="text-emerald-400 hover:text-emerald-300"
        >
          Try the example
        </button>
      </div>

      {errors.length > 0 && (
        <ul role="alert" className="mt-6 space-y-1 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}

      <div className="mt-8 space-y-4">
        {loaded.flatMap((file) =>
          file.animations.map((animation) => (
            <AnimationCard
              key={`${file.id}-${animation.name}`}
              animation={animation}
              fileName={file.fileName}
              onRemove={() =>
                setLoaded((current) =>
                  current.map((f) =>
                    f.id === file.id ? { ...f, animations: f.animations.filter((a) => a !== animation) } : f,
                  ),
                )
              }
            />
          )),
        )}
      </div>
    </main>
  );
}
