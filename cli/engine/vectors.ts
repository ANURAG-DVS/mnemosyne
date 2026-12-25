import { homedir } from "node:os";
import { join } from "node:path";
const model = "Xenova/all-MiniLM-L6-v2";
async function load() {
  const { pipeline, env } = await import("@huggingface/transformers");
  env.cacheDir = join(homedir(), ".mnemosyne", "models");
  return pipeline("feature-extraction", model, {
    dtype: "q8",
    device: "cpu",
    local_files_only: process.env.MNEMOSYNE_MODEL_DOWNLOAD === "false",
  });
}
let encoder: ReturnType<typeof load> | undefined;
export async function embed(text: string) {
  if (process.env.MNEMOSYNE_EMBEDDINGS === "false") return;
  try {
    const run = await (encoder ??= load());
    const result = await run(text, { pooling: "mean", normalize: true });
    const vector = Float32Array.from(result.data as Float32Array);
    if (vector.length === 384 && vector.every(Number.isFinite)) return vector;
  } catch {
    /* Offline and optional dependency failures use the lexical index. */
  }
}
