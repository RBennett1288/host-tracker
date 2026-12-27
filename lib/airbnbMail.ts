// Reads Airbnb's "Reservation confirmed" emails to hosts.

export type MailStay = {
  ref: string; name: string; guests: number | null; payout: number | null; pet: boolean;
  in_md: string; out_md: string; // MM-DD; the email often leaves the year out
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Null when it isn't a confirmed booking with a reservation code. */
export function parseConfirmation(subject: string, body: string): MailStay | null {
  const s = subject.replace(/\s+/g, " ").trim(), t = body.replace(/\s+/g, " ");
  const who = s.match(/reservation confirmed - (.+) arrives /i);
  const ref = t.match(/confirmation code:? (HM[A-Z0-9]{6,12})\b/i);
  if (!who || !ref) return null;

  // "8 adults, 2 infants, 1 pet". Like Airbnb, infants aren't counted as guests.
  const party = t.match(/\bguests ((?:\d+ (?:adult|child|infant|pet)[a-z]*(?:, )?)+)/i)?.[1] ?? "";
  const count = (word: string) => Number(party.match(new RegExp(`(\\d+) ${word}`, "i"))?.[1] ?? 0);
  const guests = count("adult") + count("child");

  const earn = t.match(/you earn (?:A|AU)?\$ ?([\d,]+(?:\.\d{1,2})?)/i);
  const days = [...t.matchAll(/\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*, ([a-z]{3})[a-z]* (\d{1,2})\b/gi)]
    .map((m) => [MONTHS.indexOf(m[1].toLowerCase()) + 1, Number(m[2])])
    .filter(([m]) => m > 0)
    .map(([m, d]) => `${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);

  return {
    ref: ref[1].toUpperCase(),
    name: who[1].slice(0, 120),
    guests: guests >= 1 && guests <= 99 ? guests : null,
    payout: earn ? Number(earn[1].replaceAll(",", "")) : null,
    pet: count("pet") > 0,
    in_md: days[0] ?? "",
    out_md: days[1] ?? "",
  };
}
