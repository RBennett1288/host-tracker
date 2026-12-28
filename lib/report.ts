// What a cleaner fills in at the end of a clean. The host sets it up, home by home.

export const PARTS = [
  { key: "guests", label: "How the guests left it", hint: "Clean, messy, and quick ticks like dishes done" },
  { key: "restock", label: "What needs restocking", hint: "They tick what's running low" },
  { key: "damage", label: "Any damage", hint: "You get an alert on Today if there is" },
  { key: "photos", label: "Any other photos", hint: "Extra photos, if they want to add some" },
  { key: "notes", label: "Notes for you", hint: "Anything else they'd like to say" },
] as const;
export type Part = (typeof PARTS)[number]["key"];
export type Form = Record<Part, boolean>;
export const ALL_ON: Form = { guests: true, restock: true, damage: true, photos: true, notes: true };

export type Question = { id: string; label: string; kind: "yesno" | "text"; required: boolean };
export const MAX_QUESTIONS = 15;
export const QUESTION_IDEAS: Omit<Question, "id">[] = [
  { label: "Are all doors and windows locked?", kind: "yesno", required: true },
  { label: "Is the key back in its spot?", kind: "yesno", required: true },
  { label: "Is the heating or air con off?", kind: "yesno", required: false },
  { label: "Did the guests leave anything behind?", kind: "text", required: false },
  { label: "What time did you finish?", kind: "text", required: false },
];

/** Questions that must be answered and aren't yet. */
export const missingAnswers = (questions: Question[], answers: Record<string, string>) =>
  questions.filter((q) => q.required && !answers[q.id]?.trim());
