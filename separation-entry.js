import { createSeparator } from "web-audio-separation";

let separator;
let modelPromise;

window.VQ2Separator = {
  async separate(audioUrl, onProgress = () => {}) {
    separator ??= createSeparator("UVR-MDX-NET-Voc_FT", {
      common: {
        logLevel: "error",
        onProgress,
      },
      mdx: { executionProviders: ["webgpu", "wasm"] },
    });
    separator.onProgress = onProgress;
    modelPromise ??= separator.loadModel().catch((error) => {
      modelPromise = null;
      throw error;
    });
    await modelPromise;
    const stems = await separator.separate(audioUrl);
    return { instrumentalUrl: stems[0], vocalsUrl: stems[1] };
  },
};
