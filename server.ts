import { GoogleGenAI } from "@google/genai";
import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { registerApiRoutes } from "./server/routes.ts";
import { registerVaultRoutes } from "./server/vaultRoutes.ts";
import { registerDiscoveryRoutes } from "./server/discoveryRoutes.ts";
import { registerScannerRoutes } from "./server/scannerRoutes.ts";
import { registerClaimAssistantRoutes } from "./server/claimAssistantRoutes.ts";
import { registerClaimTrackerRoutes } from "./server/claimTrackerRoutes.ts";
import { registerReadinessRoutes } from "./server/readinessRoutes.ts";
import { requireAuth, validateUploadBytes } from "./server/auth.ts";
import { maskSensitiveInText } from "./server/scannerRoutes.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("Gemini API key is not configured on the server.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

const VALID_CATEGORIES = [
  "Bank Accounts",
  "Fixed Deposits",
  "Life Insurance",
  "Health Insurance",
  "Mutual Funds",
  "Stocks and Demat",
  "EPF and PPF",
  "NPS and Pension",
  "Property and Loans",
] as const;

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "text/plain",
]);

function mapApiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes("not configured")) {
    return {
      status: 503,
      message: "Document analysis is currently unavailable because the server API key is not set.",
    };
  }
  if (raw.includes("API_KEY_INVALID") || raw.includes("403") || raw.includes("PERMISSION_DENIED")) {
    return {
      status: 502,
      message: "Unable to authorize the document analysis service. Please verify the API key in Settings > Secrets.",
    };
  }
  if (raw.includes("429") || raw.includes("RESOURCE_EXHAUSTED")) {
    return {
      status: 429,
      message: "The document analysis service reached its rate limit. Please try again shortly.",
    };
  }
  return {
    status: 500,
    message: "Could not complete the request. Please verify the input and try again.",
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "12mb" }));

  // Baseline security headers (without X-Frame-Options so iframe previews remain functional)
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });

  // Lightweight in-memory rate limiter (note: production multi-instance apps need Redis/edge limiting)
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();
  const makeLimiter = (prefix: string, maxRequests: number, windowMs: number) =>
    (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const ip = String(req.headers["x-forwarded-for"] || req.ip || "local").split(",")[0].trim();
      const key = `${prefix}:${ip}`;
      const now = Date.now();
      const bucket = rateBuckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        if (rateBuckets.size > 5000) rateBuckets.clear();
        rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
        return next();
      }
      if (bucket.count >= maxRequests) {
        return res.status(429).json({
          error: "Too many requests in a short period. Please wait a moment and try again.",
        });
      }
      bucket.count += 1;
      return next();
    };

  const authLimiter = makeLimiter("auth", 60, 60_000);
  const aiLimiter = makeLimiter("ai", 20, 60_000);
  app.use("/api/auth", authLimiter);
  app.use("/api/analyze-document", aiLimiter);
  app.use("/api/claim-assistant", aiLimiter);
  app.use("/api/discovery/:caseId/documents/:docId/scan", aiLimiter);
  app.use("/api/discovery/:caseId/claim-chat", aiLimiter);
  app.use("/api/discovery/:caseId/claim-letters/generate", aiLimiter);

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  // Phase 1 Auth, Family Management, RBAC, Emergency Access, Notifications & Claims API
  registerApiRoutes(app);
  // Phase 2 Family Financial Vault API
  registerVaultRoutes(app);
  // Phase 3 Deceased Person Asset Discovery API
  registerDiscoveryRoutes(app);
  // Phase 4 AI Document Scanner & Financial Intelligence API
  registerScannerRoutes(app);
  // Phase 5 Smart Claim Assistant & AI Claim Guidance API
  registerClaimAssistantRoutes(app);
  // Phase 6 Claim Tracker, Collaboration & PDF Reports API
  registerClaimTrackerRoutes(app);
  // Enhancement: Family Financial Readiness & Nominee Management Centre API
  registerReadinessRoutes(app);

  // Analyze uploaded financial documents or pasted text (SMS/emails/notes)
  app.post("/api/analyze-document", requireAuth, async (req, res) => {
    try {
      const { textSnippet, fileBase64, mimeType, fileName } = req.body ?? {};

      const cleanText = typeof textSnippet === "string" ? textSnippet.trim().slice(0, 12000) : "";
      const hasFile =
        typeof fileBase64 === "string" &&
        fileBase64.length > 0 &&
        typeof mimeType === "string" &&
        ALLOWED_MIME_TYPES.has(mimeType);

      if (!cleanText && !hasFile) {
        return res.status(400).json({
          error: "Please provide a supported document (PDF, PNG, JPEG, WebP, or plain text) or paste a message snippet.",
        });
      }

      if (hasFile && fileBase64.length > 10_000_000) {
        return res.status(400).json({
          error: "File exceeds the 7 MB upload limit for scanning.",
        });
      }
      if (hasFile) {
        const decodedCheck = Buffer.from(fileBase64, "base64");
        const check = validateUploadBytes(decodedCheck, mimeType);
        if (!check.ok) {
          return res.status(400).json({ error: check.error });
        }
      }

      const ai = getGeminiClient();

      const promptInstructions =
        "You are a careful financial document analyst assisting a bereaved family. " +
        "Examine the provided document or message snippet and identify possible financial institutions, " +
        "asset categories, masked account or policy reference clues, and practical next documents needed. " +
        "Mask all sensitive numbers so at most the last 4 digits are shown (e.g., XXXX4821). " +
        "Never fabricate account balances or institutions not supported by the input. " +
        "Choose categories strictly from: " +
        VALID_CATEGORIES.join(", ") +
        ".";

      const contentBlocks: Array<
        | { type: "text"; text: string }
        | { type: "image"; mime_type: string; data: string }
        | { type: "document"; mime_type: string; data: string }
      > = [];

      if (hasFile) {
        if (mimeType === "text/plain") {
          const decoded = Buffer.from(fileBase64, "base64").toString("utf-8").slice(0, 12000);
          contentBlocks.push({
            type: "text",
            text: `Document file (${String(fileName || "uploaded.txt").slice(0, 120)}):\n${decoded}`,
          });
        } else if (mimeType === "application/pdf") {
          contentBlocks.push({
            type: "document",
            mime_type: "application/pdf",
            data: fileBase64,
          });
        } else {
          contentBlocks.push({
            type: "image",
            mime_type: mimeType,
            data: fileBase64,
          });
        }
      }

      if (cleanText) {
        contentBlocks.push({
          type: "text",
          text: `Additional text or message snippet:\n${cleanText}`,
        });
      }

      contentBlocks.push({
        type: "text",
        text: "Extract every possible financial lead and summarize recommended next documents.",
      });

      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: contentBlocks,
        system_instruction: promptInstructions,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              summary: {
                type: "string",
                description: "Short plain-language summary of what was found in the document.",
              },
              detectedAssets: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    institution: { type: "string" },
                    category: { type: "string" },
                    maskedReference: { type: "string" },
                    evidenceNote: { type: "string" },
                    suggestedDocuments: {
                      type: "array",
                      items: { type: "string" },
                    },
                  },
                  required: [
                    "institution",
                    "category",
                    "maskedReference",
                    "evidenceNote",
                    "suggestedDocuments",
                  ],
                },
              },
              disclaimer: { type: "string" },
            },
            required: ["summary", "detectedAssets", "disclaimer"],
          },
        },
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        return res.status(502).json({
          error: "The scanner returned an empty response. Please try again with a clearer document.",
        });
      }

      const parsed = JSON.parse(rawOutput) as {
        summary?: string;
        detectedAssets?: Array<{
          institution?: string;
          category?: string;
          maskedReference?: string;
          evidenceNote?: string;
          suggestedDocuments?: string[];
        }>;
        disclaimer?: string;
      };
      return res.json({
        summary: maskSensitiveInText(String(parsed.summary || "")),
        detectedAssets: Array.isArray(parsed.detectedAssets)
          ? parsed.detectedAssets.map((a) => ({
              institution: maskSensitiveInText(String(a.institution || "")),
              category: String(a.category || ""),
              maskedReference: maskSensitiveInText(String(a.maskedReference || "")),
              evidenceNote: maskSensitiveInText(String(a.evidenceNote || "")),
              suggestedDocuments: Array.isArray(a.suggestedDocuments)
                ? a.suggestedDocuments.map((d) => String(d))
                : [],
            }))
          : [],
        disclaimer: String(parsed.disclaimer || ""),
      });
    } catch (error) {
      const mapped = mapApiError(error);
      return res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Smart Claim Assistant endpoint
  app.post("/api/claim-assistant", requireAuth, async (req, res) => {
    try {
      const { question, contextSummary } = req.body ?? {};
      const cleanQuestion = typeof question === "string" ? question.trim().slice(0, 1500) : "";
      const cleanContext =
        typeof contextSummary === "string" ? contextSummary.trim().slice(0, 2000) : "";

      if (!cleanQuestion) {
        return res.status(400).json({ error: "Please enter a question to continue." });
      }

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: cleanContext
          ? `Case context: ${cleanContext}\n\nQuestion: ${cleanQuestion}`
          : cleanQuestion,
        system_instruction:
          "You are a calm, empathetic, practical claim guidance assistant for Family Claim Helper. " +
          "Explain typical documentation requirements, nominee vs. legal heir distinctions, " +
          "and institution-specific claim steps in plain, structured language. " +
          "Always clarify that you provide general informational guidance, not legal advice, " +
          "and that Family Claim Helper never directly transfers claim money. " +
          "Keep responses concise and well-organized.",
        store: false,
      });

      const reply = interaction.output_text?.trim();
      if (!reply) {
        return res.status(502).json({ error: "No guidance could be generated. Please try again." });
      }
      return res.json({ reply });
    } catch (error) {
      const mapped = mapApiError(error);
      return res.status(mapped.status).json({ error: mapped.message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }

  // Safe fallback error handler (never leaks stack traces to clients)
  app.use((_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) return;
    res.status(400).json({ error: "Invalid request payload. Please verify your input and try again." });
  });

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Family Claim Helper server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
