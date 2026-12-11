import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { callTool } from "./ai-call";
import { MOOD_IDS, THEMES, THEME_IDS } from "./themes";
import { cleanInsights, type MeetingInsights } from "./meeting-types";

export type Candidate = { kind: "lead" | "project"; id: string; name: string; detail: string; timeHint?: string };

const list = (desc: string) => ({ type: "array", items: { type: "string" }, description: desc }) as const;
const pairs = (desc: string) =>
  ({
    type: "array",
    description: desc,
    items: { type: "object", properties: { what: { type: "string" }, room: { type: "string", description: "Room it's for, if said" } }, required: ["what"] },
  }) as const;

const TOOL: Anthropic.Messages.Tool = {
  name: "save_meeting",
  description: "Save what the client said in this interior design meeting, and which client it was.",
  input_schema: {
    type: "object",
    properties: {
      summary: { type: "string", description: "3–6 sentences in English: what was discussed, what the client wants, what was decided." },
      likes: pairs("Specific things the client liked or asked for (furniture, finishes, layouts, features), in short phrases, e.g. 'walnut fluted panel behind TV'."),
      dislikes: pairs("Specific things the client rejected or doesn't want, e.g. 'high-gloss kitchen shutters'."),
      colours: { type: "object", properties: { liked: list("Colours liked, plain names"), disliked: list("Colours disliked") }, required: ["liked", "disliked"] },
      materials: { type: "object", properties: { liked: list("Materials / finishes liked: walnut, Italian marble, fluted glass, matt laminate…"), disliked: list("Materials disliked") }, required: ["liked", "disliked"] },
      styles: list("Overall styles that fit, e.g. 'warm modern', 'Japandi', 'classic Indian'"),
      rooms: {
        type: "array",
        description: "Wishes per room",
        items: { type: "object", properties: { room: { type: "string" }, wishes: { type: "array", items: { type: "string" } } }, required: ["room", "wishes"] },
      },
      people: {
        type: "array",
        description: "Family members and what each wants (e.g. mother wants a puja unit)",
        items: { type: "object", properties: { who: { type: "string" }, wants: { type: "string" } }, required: ["who", "wants"] },
      },
      budget: { type: "string", description: "Budget mentioned, as said (e.g. 'about 15 lakh'), or empty" },
      timeline: { type: "string", description: "Timeline / move-in date mentioned, or empty" },
      actions: {
        type: "array",
        description: "Follow-ups promised in the meeting",
        items: { type: "object", properties: { task: { type: "string" }, owner: { type: "string", enum: ["designer", "client", "team"] }, due: { type: "string" } }, required: ["task", "owner"] },
      },
      theme: {
        type: "object",
        description: "The closest design theme from the list, if the meeting says enough about style; otherwise omit",
        properties: { id: { type: "string", enum: THEME_IDS }, why: { type: "string" } },
        required: ["id", "why"],
      },
      mood: { type: "string", enum: MOOD_IDS as string[], description: "Lighting mood they'd like, only if it came up" },
      clientName: { type: "string", description: "The client's name if heard, else empty" },
      place: { type: "string", description: "Flat / building / area mentioned, else empty" },
      match: {
        type: "object",
        description: "Which listed lead or project this meeting is with. Use the id from the list. Omit if none fits.",
        properties: {
          id: { type: "string" },
          confidence: { type: "string", enum: ["high", "medium", "low"], description: "high only if a name, phone or address in the meeting clearly matches" },
          why: { type: "string" },
        },
        required: ["id", "confidence", "why"],
      },
    },
    required: ["summary", "likes", "dislikes", "colours", "materials", "styles", "rooms", "people", "actions"],
  },
};

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export async function readMeeting(input: {
  segments: { speaker: string; start: number; text: string }[];
  photos: { data: string; type: string }[];
  recordedAt: Date;
  recorder: string | null;
  candidates: Candidate[];
}): Promise<{ insights: MeetingInsights; match: { id: string; confidence: string; why: string } | null }> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const transcript = input.segments.map((s) => `[${fmt(s.start)}] ${s.speaker}: ${s.text}`).join("\n").slice(0, 120_000);
  const themes = Object.values(THEMES)
    .map((t) => `${t.id}: ${t.label} — ${t.blurb}`)
    .join("\n");
  const cands = input.candidates.length
    ? input.candidates.map((c) => `${c.id} | ${c.kind} | ${c.name} | ${c.detail}${c.timeHint ? ` | ${c.timeHint}` : ""}`).join("\n")
    : "(none)";
  const text = [
    `Recorded ${input.recordedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} (IST)${input.recorder ? ` by ${input.recorder} of Zukhti Home (interior designers)` : " by the Zukhti Home team"}, on smart glasses or a phone.`,
    "The speakers are the Zukhti team member and the client (and maybe family). People may speak Hindi, Hinglish, Marathi or English — write everything in English.",
    "Only record what the CLIENT side wants or rejects, not the designer's own suggestions unless the client agreed.",
    input.photos.length ? `${input.photos.length} still pictures from the recording are attached (what was being shown).` : "",
    `\nDesign themes:\n${themes}`,
    `\nLeads and projects it could be (id | kind | name | details | timing):\n${cands}`,
    `\nTranscript:\n${transcript || "(no speech — pictures only)"}`,
  ]
    .filter(Boolean)
    .join("\n");
  const content: Anthropic.Messages.ContentBlockParam[] = [
    ...input.photos.slice(0, 6).map((p) => ({ type: "image" as const, source: { type: "base64" as const, media_type: p.type as "image/jpeg", data: p.data } })),
    { type: "text", text },
  ];
  const out = await callTool<Record<string, unknown>>(
    client,
    {
      model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
      max_tokens: 4000,
      system: "You are Zuki, the assistant of Zukhti Home, a turnkey interior design company. You turn recorded client meetings into a clear taste profile for the designers. Be specific and faithful to what was said; never invent preferences.",
      tools: [TOOL],
      messages: [{ role: "user", content }],
    },
    "save_meeting",
    180_000,
  );
  const m = (out.match ?? null) as { id?: string; confidence?: string; why?: string } | null;
  const valid = m?.id && input.candidates.some((c) => c.id === m.id);
  return {
    insights: cleanInsights(out, THEME_IDS, MOOD_IDS as string[]),
    match: valid ? { id: m!.id!, confidence: String(m!.confidence ?? "low"), why: String(m!.why ?? "").slice(0, 300) } : null,
  };
}
