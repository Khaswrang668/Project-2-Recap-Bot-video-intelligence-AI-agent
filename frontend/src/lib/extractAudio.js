import { FFmpeg } from "@ffmpeg/ffmpeg"
import { toBlobURL } from "@ffmpeg/util"

const CORE_VERSION = "0.12.10"
const CORE_BASE = `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist/esm`

let coreAssets = null

function loadCoreAssets() {
  if (!coreAssets) {
    coreAssets = Promise.all([
      toBlobURL(`${CORE_BASE}/ffmpeg-core.js`, "text/javascript"),
      toBlobURL(`${CORE_BASE}/ffmpeg-core.wasm`, "application/wasm"),
    ]).then(([coreURL, wasmURL]) => ({ coreURL, wasmURL }))
    coreAssets.catch(() => {
      coreAssets = null
    })
  }
  return coreAssets
}

export async function extractAudio(file, { onStage, signal } = {}) {
  if (signal?.aborted) throw new Error("Upload cancelled.")

  onStage?.({ stage: "loading", progress: 0 })
  const { coreURL, wasmURL } = await loadCoreAssets()

  const ffmpeg = new FFmpeg()
  const onAbort = () => ffmpeg.terminate()
  signal?.addEventListener("abort", onAbort)

  try {
    await ffmpeg.load({ coreURL, wasmURL })
    if (signal?.aborted) throw new Error("Upload cancelled.")

    // Mount instead of copying, so big videos aren't duplicated in RAM
    await ffmpeg.createDir("/in")
    await ffmpeg.mount("WORKERFS", { files: [new File([file], "input")] }, "/in")

    ffmpeg.on("progress", ({ progress }) => {
      if (progress >= 0 && progress <= 1) onStage?.({ stage: "extracting", progress })
    })
    onStage?.({ stage: "extracting", progress: 0 })

    const code = await ffmpeg.exec([
      "-i", "/in/input",
      "-vn", "-ac", "1", "-ar", "16000", "-b:a", "16k",
      "out.mp3",
    ])
    if (code !== 0) throw new Error("Could not read audio from this video.")

    const data = await ffmpeg.readFile("out.mp3")
    if (!data || data.length < 1000) throw new Error("No audio found in this video.")

    const baseName = file.name.replace(/\.[^.]+$/, "") || "audio"
    return new File([data], `${baseName}.mp3`, { type: "audio/mpeg" })
  } finally {
    signal?.removeEventListener("abort", onAbort)
    ffmpeg.terminate()
  }
}