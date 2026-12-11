import Link from "next/link";
import { normaliseTaste } from "@/lib/meeting-types";
import { THEMES } from "@/lib/themes";

const Chips = ({ items, tone }: { items: string[]; tone: "olive" | "clay" | "neutral" }) => (
  <div className="flex flex-wrap gap-1.5">
    {items.map((x, i) => (
      <span
        key={i}
        className={`rounded-full border px-2.5 py-0.5 text-xs ${tone === "olive" ? "border-olive/30 bg-olive-soft text-olive" : tone === "clay" ? "border-clay/30 bg-clay-soft text-clay" : "border-line bg-ivory text-ink"}`}
      >
        {x}
      </span>
    ))}
  </div>
);

/** The client's taste, gathered from recorded meetings. */
export function TasteCard({ taste, recordHref }: { taste: unknown; recordHref: string }) {
  const t = normaliseTaste(taste);
  const theme = t.theme ? THEMES[t.theme.id] : null;
  const loved = [...t.likes.map((x) => (x.room ? `${x.what} (${x.room})` : x.what))];
  const no = [...t.dislikes.map((x) => (x.room ? `${x.what} (${x.room})` : x.what))];
  return (
    <section className="card p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="h-display text-xl leading-tight">Client taste</h2>
        <Link href={recordHref} className="btn-ghost px-3 py-1.5 text-xs">
          🕶️ Add a meeting
        </Link>
      </div>
      {!t.meetings ? (
        <p className="text-sm text-muted">Nothing yet. Record the next meeting on the glasses or a phone — Zuki will note what the client likes and dislikes here.</p>
      ) : (
        <div className="grid gap-3 text-sm">
          {theme && (
            <div className="flex items-center gap-3 rounded-xl bg-paper p-2.5">
              <span className="flex h-8 w-8 shrink-0 overflow-hidden rounded-full border border-line">
                <span className="h-full w-1/2" style={{ background: theme.floor.base }} />
                <span className="h-full w-1/2" style={{ background: theme.fabric }} />
              </span>
              <span>
                <b>{theme.label}</b> <span className="text-muted">— {t.theme!.why}</span>
              </span>
            </div>
          )}
          {loved.length > 0 && (
            <div>
              <p className="label">Likes</p>
              <Chips items={loved.slice(-24)} tone="olive" />
            </div>
          )}
          {no.length > 0 && (
            <div>
              <p className="label">Doesn&apos;t want</p>
              <Chips items={no.slice(-24)} tone="clay" />
            </div>
          )}
          {(t.colours.liked.length > 0 || t.materials.liked.length > 0) && (
            <div>
              <p className="label">Colours &amp; materials</p>
              <Chips items={[...t.colours.liked, ...t.materials.liked]} tone="neutral" />
              {(t.colours.disliked.length > 0 || t.materials.disliked.length > 0) && (
                <p className="mt-1 text-xs text-muted">Not: {[...t.colours.disliked, ...t.materials.disliked].join(", ")}</p>
              )}
            </div>
          )}
          {Object.keys(t.rooms).length > 0 && (
            <div>
              <p className="label">Room by room</p>
              <ul className="grid gap-1">
                {Object.entries(t.rooms).map(([room, wishes]) => (
                  <li key={room}>
                    <b>{room}:</b> {wishes.join("; ")}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {t.people.length > 0 && (
            <div>
              <p className="label">Family</p>
              <ul className="grid gap-0.5">
                {t.people.map((p, i) => (
                  <li key={i}>
                    <b>{p.who}:</b> {p.wants}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {(t.budget || t.timeline) && (
            <p className="text-xs text-muted">
              {t.budget ? `Budget: ${t.budget}` : ""}
              {t.budget && t.timeline ? " · " : ""}
              {t.timeline ? `Timeline: ${t.timeline}` : ""}
            </p>
          )}
          <p className="text-xs text-muted">From {t.meetings} recorded meeting{t.meetings === 1 ? "" : "s"}.</p>
        </div>
      )}
    </section>
  );
}
