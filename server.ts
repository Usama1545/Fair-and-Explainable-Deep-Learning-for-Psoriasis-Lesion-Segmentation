import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_FITZPATRICK_RAW_URL =
  "https://raw.githubusercontent.com/Usama1545/Fair-and-Explainable-Deep-Learning-for-Psoriasis-Lesion-Segmentation-Across-Diverse-Skin-Tones/main/fitzpatrick17k.csv";

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/api/dataset/default-csv", async (_req, res) => {
    try {
      const response = await fetch(DEFAULT_FITZPATRICK_RAW_URL, {
        headers: { Accept: "text/csv, text/plain" },
      });
      if (!response.ok) {
        res.status(502).json({
          error: `Upstream GitHub CSV returned status ${response.status}`,
        });
        return;
      }
      const csvText = await response.text();
      res.json({
        sourceUrl: DEFAULT_FITZPATRICK_RAW_URL,
        csvText,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to fetch default CSV";
      res.status(502).json({ error: message });
    }
  });

  app.post("/api/ai/explain", async (req, res) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          "Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to use the AI Review Assistant.",
      });
      return;
    }

    const body = req.body as {
      question?: unknown;
      caseContext?: Record<string, unknown>;
    };

    if (
      !body ||
      typeof body.question !== "string" ||
      body.question.trim().length === 0 ||
      !body.caseContext ||
      typeof body.caseContext !== "object"
    ) {
      res.status(400).json({
        error: "Invalid request: provide a non-empty question and structured caseContext.",
      });
      return;
    }

    const question = body.question.trim().slice(0, 1000);
    const structuredJson = JSON.stringify(body.caseContext, null, 2).slice(0, 12000);

    const systemInstruction = `You are a technical segmentation-audit assistant for a university Intro to AI research prototype ("Fitzpatrick Thresholding Fairness Review").

STRICT SAFETY & EPISTEMIC RULES:
1. This application is a research prototype for auditing lesion segmentation masks across Fitzpatrick skin-tone groups. It is NOT a diagnostic tool.
2. NEVER output a medical diagnosis, clinical severity estimate, prognosis, or treatment advice. If the user asks for diagnosis, severity, or treatment, refuse cleanly and redirect to segmentation overlap metrics.
3. Rely ONLY on the structured JSON metrics and spatial region descriptions supplied in the prompt. NEVER invent numbers, pixel counts, Dice/IoU scores, or regions that are not in the JSON.
4. When explaining boundary disagreements, cite the exact provided region labels, quadrant locations, false-positive/false-negative percentages, and threshold values from the structured JSON (e.g., "the prediction extends beyond the ground truth along the upper-left edge").
5. Explicitly state uncertainty whenever: masks are pending, skin-tone labels are missing (-1), sample counts are small (n < 30), annotators disagree, or data is marked simulated (isSimulated: true).
6. Keep responses concise, factual, structured (short paragraphs or plain bullets), and clearly framed as a model suggestion supporting human review.`;

    const prompt = `Structured Case Audit Data (Computed Facts):\n${structuredJson}\n\nReviewer Question:\n${question}`;

    try {
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          systemInstruction,
        },
      });

      const text = response.text?.trim();
      if (!text) {
        res.status(502).json({
          error: "Model returned an empty response. Please retry.",
        });
        return;
      }

      res.json({
        suggestion: text,
        model: "gemini-4-hydrogen",
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to generate explanation from Gemini API.";
      res.status(502).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const port = 3000;
  app.listen(port, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
