/**
 * What the AI takes from a recorded client meeting, and the client's taste profile built up from meetings.
 * Shared by the server and the browser.
 */

export type MeetingInsights = {
  summary: string;
  likes: { what: string; room?: string }[];
  dislikes: { what: string; room?: string }[];
  colours: { liked: string[]; disliked: string[] };
  materials: { liked: string[]; disliked: string[] };
  styles: string[];
  rooms: { room: string; wishes: string[] }[];
  people: { who: string; wants: string }[];
  budget: string | null;
  timeline: string | null;
  actions: { task: string; owner: "designer" | "client" | "team"; due?: string }[];
  theme: { id: string; why: string } | null;
  mood: string | null;
  clientName: string | null;
  place: string | null;
};

export type TasteItem = { what: string; room?: string; from: string; at: string };
export type TasteProfile = {
  likes: TasteItem[];
  dislikes: TasteItem[];
  colours: { liked: string[]; disliked: string[] };
  materials: { liked: string[]; disliked: string[] };
  styles: string[];
  rooms: Record<string, string[]>;
  people: { who: string; wants: string }[];
  budget: string | null;
  timeline: string | null;
  theme: { id: string; why: string } | null;
  mood: string | null;
  meetings: number;
  updatedAt: string | null;
};

const str = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const strs = (v: unknown, max = 30) =>
  Array.isArray(v)
    ? [...new Set(v.map((x) => str(x, 80)).filter(Boolean))].slice(0, max)
    : [];

export function cleanInsights(raw: unknown, themeIds: string[], moodIds: string[]): MeetingInsights {
  const o = (raw ?? {}) as Record<string, unknown>;
  const pairs = (v: unknown) =>
    Array.isArray(v)
      ? v
          .map((x) => {
            const p = (x ?? {}) as Record<string, unknown>;
            const what = str(p.what, 200);
            const room = str(p.room, 60);
            return what ? { what, ...(room ? { room } : {}) } : null;
          })
          .filter((x): x is { what: string; room?: string } => !!x)
          .slice(0, 40)
      : [];
  const lr = (v: unknown) => {
    const p = (v ?? {}) as Record<string, unknown>;
    return { liked: strs(p.liked), disliked: strs(p.disliked) };
  };
  const th = (o.theme ?? null) as Record<string, unknown> | null;
  const themeId = th && themeIds.includes(String(th.id)) ? String(th.id) : null;
  return {
    summary: str(o.summary, 2000),
    likes: pairs(o.likes),
    dislikes: pairs(o.dislikes),
    colours: lr(o.colours),
    materials: lr(o.materials),
    styles: strs(o.styles, 12),
    rooms: Array.isArray(o.rooms)
      ? o.rooms
          .map((x) => {
            const p = (x ?? {}) as Record<string, unknown>;
            const room = str(p.room, 60);
            return room ? { room, wishes: strs(p.wishes, 20).map((w) => w) } : null;
          })
          .filter((x): x is { room: string; wishes: string[] } => !!x && x.wishes.length > 0)
          .slice(0, 20)
      : [],
    people: Array.isArray(o.people)
      ? o.people
          .map((x) => {
            const p = (x ?? {}) as Record<string, unknown>;
            const who = str(p.who, 60),
              wants = str(p.wants, 300);
            return who && wants ? { who, wants } : null;
          })
          .filter((x): x is { who: string; wants: string } => !!x)
          .slice(0, 10)
      : [],
    budget: str(o.budget, 200) || null,
    timeline: str(o.timeline, 200) || null,
    actions: Array.isArray(o.actions)
      ? o.actions
          .map((x) => {
            const p = (x ?? {}) as Record<string, unknown>;
            const task = str(p.task, 300);
            const owner = ["designer", "client", "team"].includes(String(p.owner)) ? (p.owner as "designer" | "client" | "team") : "team";
            const due = str(p.due, 60);
            return task ? { task, owner, ...(due ? { due } : {}) } : null;
          })
          .filter((x): x is MeetingInsights["actions"][number] => !!x)
          .slice(0, 20)
      : [],
    theme: themeId ? { id: themeId, why: str(th?.why, 300) } : null,
    mood: moodIds.includes(String(o.mood)) ? String(o.mood) : null,
    clientName: str(o.clientName ?? o.client_name, 120) || null,
    place: str(o.place, 200) || null,
  };
}

export function emptyTaste(): TasteProfile {
  return { likes: [], dislikes: [], colours: { liked: [], disliked: [] }, materials: { liked: [], disliked: [] }, styles: [], rooms: {}, people: [], budget: null, timeline: null, theme: null, mood: null, meetings: 0, updatedAt: null };
}

export function normaliseTaste(raw: unknown): TasteProfile {
  if (!raw || typeof raw !== "object") return emptyTaste();
  return { ...emptyTaste(), ...(raw as TasteProfile) };
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Adds one meeting's insights to the profile. Newer statements win: something liked now that was disliked
 * before moves across (and the other way round). Lists stay de-duplicated.
 */
export function mergeTaste(raw: unknown, ins: MeetingInsights, meetingId: string, at: Date): TasteProfile {
  const t = normaliseTaste(raw);
  const stamp = at.toISOString();
  const addItems = (list: TasteItem[], other: TasteItem[], items: { what: string; room?: string }[]) => {
    for (const it of items) {
      const k = key(it.what);
      const oi = other.findIndex((x) => key(x.what) === k);
      if (oi >= 0) other.splice(oi, 1);
      const i = list.findIndex((x) => key(x.what) === k);
      const entry = { what: it.what, ...(it.room ? { room: it.room } : {}), from: meetingId, at: stamp };
      if (i >= 0) list[i] = entry;
      else list.push(entry);
    }
  };
  const likes = [...t.likes],
    dislikes = [...t.dislikes];
  addItems(likes, dislikes, ins.likes);
  addItems(dislikes, likes, ins.dislikes);
  const lr = (cur: { liked: string[]; disliked: string[] }, add: { liked: string[]; disliked: string[] }) => {
    const liked = cur.liked.filter((x) => !add.disliked.some((y) => key(y) === key(x)));
    const disliked = cur.disliked.filter((x) => !add.liked.some((y) => key(y) === key(x)));
    for (const x of add.liked) if (!liked.some((y) => key(y) === key(x))) liked.push(x);
    for (const x of add.disliked) if (!disliked.some((y) => key(y) === key(x))) disliked.push(x);
    return { liked: liked.slice(-30), disliked: disliked.slice(-30) };
  };
  const rooms = { ...t.rooms };
  for (const r of ins.rooms) {
    const cur = rooms[r.room] ?? [];
    for (const w of r.wishes) if (!cur.some((c) => key(c) === key(w))) cur.push(w);
    rooms[r.room] = cur.slice(-20);
  }
  const people = [...t.people];
  for (const p of ins.people) {
    const i = people.findIndex((x) => key(x.who) === key(p.who) && key(x.wants) === key(p.wants));
    if (i < 0) people.push(p);
  }
  return {
    likes: likes.slice(-60),
    dislikes: dislikes.slice(-60),
    colours: lr(t.colours, ins.colours),
    materials: lr(t.materials, ins.materials),
    styles: [...new Set([...t.styles.filter((s) => !ins.styles.some((x) => key(x) === key(s))), ...ins.styles])].slice(-12),
    rooms,
    people: people.slice(-15),
    budget: ins.budget ?? t.budget,
    timeline: ins.timeline ?? t.timeline,
    theme: ins.theme ?? t.theme,
    mood: ins.mood ?? t.mood,
    meetings: t.meetings + 1,
    updatedAt: stamp,
  };
}

export const MEETING_STATUS_LABELS: Record<string, string> = {
  queued: "Waiting",
  transcribing: "Transcribing",
  thinking: "Reading the meeting",
  needs_client: "Which client?",
  done: "Done",
  failed: "Failed",
};
