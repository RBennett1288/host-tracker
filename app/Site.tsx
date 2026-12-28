import type { Stay } from "@/lib/stays";

/** Which site a booking came from. A name in the site's colour, as their logos need written permission. */
export default function Site({ stay }: { stay: Pick<Stay, "source" | "from"> }) {
  return <span className={`site ${stay.source}`}>{stay.from || "Added by you"}</span>;
}

/** What the calendar colours mean. */
export const SiteKey = () => <p className="key"><span><i className="airbnb" />Airbnb</span><span><i className="booking" />Booking.com</span><span><i className="stayz" />Stayz</span><span><i className="manual" />Added by you</span></p>;
