/** The source and licence manifest saved with every render (see src/server/video/render.ts). */
export interface Manifest {
  documentary: string;
  script: { version: number; approvedBy: string | null; approvedAt: string | null };
  render: { id: string; format: string; width: number; height: number; seconds: number };
  containsAiReconstruction: boolean;
  images: {
    title: string;
    kind: string;
    source: string;
    sourceUrl: string | null;
    license: string;
    attribution: string;
    scenes: number[];
  }[];
  narration: {
    scene: number;
    source: string;
    provider: string | null;
    voice: string | null;
    voiceLicense: string | null;
  }[];
  syntheticVoice: boolean;
  music: { title: string; license: string; attribution: string | null } | null;
  sources: { title: string; url: string | null; scenes: number[] }[];
  generatedAt: string;
}
