"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="wrap"><div className="lg-phone">
      <h1 style={{ fontSize: 24, margin: "0 0 4px" }}>Something went wrong</h1>
      <p className="muted">Your saved details are safe. Try again, and if it keeps happening, check that the database step in Supabase was run.</p>
      <button type="button" className="lg-btn" onClick={reset}>Try again</button>
    </div></main>
  );
}
