"use client";

import { joinAsManager } from "../actions";
import { useSave } from "../useSave";

export default function Join({ invite }: { invite: { id: string; host: string } }) {
  const { busy, run, problem } = useSave();
  return (
    <div className="lg-phone ap-invite"><div className="lg-mail">
      <h3>You&apos;re invited to help run {invite.host ? `${invite.host}'s` : "a host's"} homes</h3>
      <p>As a manager you&apos;ll see the bookings, cleans, guests and money, and can change them.</p>
      <button type="button" className="lg-btn" disabled={busy} onClick={() => run(() => joinAsManager(invite.id))}>{busy ? "One moment…" : "Accept invite"}</button>
      {problem}
    </div></div>
  );
}
