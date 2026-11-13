import "server-only";
import { GoogleGenAI, HarmBlockThreshold, HarmCategory, type Content, type SafetySetting } from "@google/genai";
import type { z } from "zod";
import { env } from "@/lib/env";

export class GeminiError extends Error {}

/**
 * Health and addiction conversations mention drugs, alcohol, violence and self-harm. Gemini's default
 * filters block some of that by default, so recovery talk gets refused. These settings block only
 * high-probability harm; the app's own crisis handling and topic rules still apply.
 */
const SAFETY: SafetySetting[] = [
  HarmCategory.HARM_CATEGORY_HARASSMENT,
  HarmCategory.HARM_CATEGORY_HATE_SPEECH,
  HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
  HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
].map((category) => ({ category, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH }));

let client: GoogleGenAI | null = null;
const gemini = () => {
  if (!env.geminiApiKey) throw new GeminiError("GEMINI_API_KEY is not set");
  return (client ??= new GoogleGenAI({ apiKey: env.geminiApiKey }));
};

export type JsonCall<T extends z.ZodType> = {
  system: string;
  /** Turns in order. Gemini expects "user" and "model" roles. */
  contents: Content[];
  schema: object;
  zod: T;
  maxOutputTokens: number;
  temperature?: number;
};

/**
 * One structured reply, checked against the zod schema. Returns null when the model declined or the
 * reply can't be read, so callers can show a safe message rather than an error.
 */
export async function generateJson<T extends z.ZodType>(call: JsonCall<T>): Promise<z.infer<T> | null> {
  let res;
  try {
    res = await gemini().models.generateContent({
      model: env.geminiModel,
      contents: call.contents,
      config: {
        systemInstruction: call.system,
        responseMimeType: "application/json",
        responseJsonSchema: call.schema,
        maxOutputTokens: call.maxOutputTokens,
        temperature: call.temperature ?? 0.6,
        safetySettings: SAFETY,
        // Quick replies don't need the model's private reasoning, and it costs more.
        thinkingConfig: { thinkingBudget: 0 },
      },
    });
  } catch (error) {
    throw new GeminiError(error instanceof Error ? error.message : "The AI service didn't respond.");
  }

  if (res.promptFeedback?.blockReason) return null;
  const finish = res.candidates?.[0]?.finishReason;
  if (finish && finish !== "STOP" && finish !== "MAX_TOKENS") return null;

  let raw: unknown;
  try {
    raw = JSON.parse(res.text ?? "");
  } catch {
    return null;
  }
  const parsed = call.zod.safeParse(raw);
  return parsed.success ? (parsed.data as z.infer<T>) : null;
}

/** Converts stored messages to Gemini turns. Gemini wants the first turn from the user, so the app's opening greeting goes into the instructions instead. */
export function toContents(messages: { role: "user" | "assistant"; content: string }[]): { contents: Content[]; opening: string } {
  const opening: string[] = [];
  let i = 0;
  while (i < messages.length && messages[i].role === "assistant") opening.push(messages[i++].content);
  const contents: Content[] = messages.slice(i).map((m) => ({
    role: m.role === "user" ? "user" : "model",
    parts: [{ text: m.content }],
  }));
  return { contents, opening: opening.join("\n\n") };
}
