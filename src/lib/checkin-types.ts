/** What one check-in is about: the projects to ask about and the items waiting on this person. */
export type CheckinAgenda = {
  projects: { id: string; name: string; note: string }[];
  /** Projects left out because the list was long; they come first next time. */
  more: number;
  pending: string[];
};
export const CHECKIN_HOURS = Array.from({ length: 12 }, (_, i) => `${String(i + 9).padStart(2, "0")}:00`);

export const hourLabel = (t: string) => {
  const h = Number(t.slice(0, 2));
  return `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
};
