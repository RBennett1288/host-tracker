import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy policy, Host Tracker" };

const Contact = () => <>reply to the last sign-in code email we sent you</>;

/** Open to everyone, signed in or not. Update the date at the bottom whenever the words change. */
export default function Page() {
  return (
    <main className="wrap legal">
      <p><Link href="/" className="ap-back">Back to Host Tracker</Link></p>
      <h1>Privacy policy</h1>
      <p className="muted">Last updated 28 December 2026</p>

      <h2>Who we are</h2>
      <p>Host Tracker is an app that helps short-stay hosts manage bookings, cleaning and costs. It is a trial, run by an individual in Australia (&ldquo;we&rdquo;, &ldquo;us&rdquo;). It isn&apos;t a registered business yet. We&apos;ll add the business name, ABN and a contact address here once we have them.</p>
      <p>This policy covers hosts, the managers and cleaners they invite, and the guests whose details hosts keep in the app.</p>
      <p><b>To contact us about privacy,</b> <Contact />. If you&apos;ve never signed in, ask the host who has your details to pass your question on to us.</p>

      <h2>What we collect</h2>
      <h3>Hosts</h3>
      <p>Name, email address, country and time zone. Home details, photos, entry instructions and door codes. Wi-Fi details. Bookings, income, costs, receipts, and mortgage or rent payments. This comes from the host, and from any booking calendars or emails they connect.</p>
      <h3>Managers</h3>
      <p>Name and email address, from the host who invites them.</p>
      <h3>Cleaners</h3>
      <p>Name and email address, from the host who invites them. Jobs, availability, checklists, reports and photos. Phone number, ABN, bank details and invoices, if the cleaner adds them.</p>
      <h3>Guests</h3>
      <p>Name, stay dates, number of guests, whether they bring a pet, booking reference, amount paid, how they left the home, any damage, review drafts and the host&apos;s notes. This comes from the host, their booking sites, their booking emails and their cleaner.</p>
      <p>Please don&apos;t put sensitive information in notes, such as someone&apos;s health, religion or ID documents. We don&apos;t ask for it and don&apos;t need it.</p>
      <p><b>Gmail connection.</b> This is optional. A host can let a small Google script look in their Gmail every hour for Airbnb booking confirmations and send us their text. Google&apos;s permission lets the script read all their email, but it only opens those confirmations, and it can&apos;t send, change or delete anything. Hosts can use the script we publish, or run a private copy of their own. We save the booking details from those emails, not the emails themselves, and use them only to fill in that host&apos;s bookings. The host can disconnect at any time, in the app or in their Google account.</p>
      <p><b>Photos.</b> We shrink photos before they are uploaded, which also removes hidden location data. Invoices sent as PDF files are kept as they are.</p>
      <p><b>Technical information.</b> Our hosting providers keep logs that can include IP addresses, device details and the pages opened. If you turn on notifications, we store what is needed to reach that device.</p>
      <p><b>Cookies.</b> We use cookies only to keep you signed in and remember your choices. Answers to the first setup are kept on your device until you finish. We don&apos;t use advertising or tracking cookies.</p>

      <h2>How we use it</h2>
      <ul>
        <li>To run the app, including bookings, cleaning jobs, reminders, reports and guest guides.</li>
        <li>To send sign-in codes, job emails and notifications.</li>
        <li>To fix problems, answer questions and keep the app secure.</li>
        <li>To meet our legal obligations.</li>
      </ul>
      <p>We don&apos;t sell personal information, show advertising or send marketing emails without your permission.</p>
      <p>The app drafts reviews and works out reminders automatically. A person always decides what to do with them, and we don&apos;t use automated decisions that significantly affect anyone.</p>

      <h2>Who can see it</h2>
      <ul>
        <li><b>Hosts and their managers</b> see the information for the host&apos;s own homes. Hosts can&apos;t see each other&apos;s information.</li>
        <li><b>Cleaners</b> see only the homes and jobs they are given, including clean dates, how many guests are staying and whether there is a dog. They don&apos;t see guest names, booking amounts or the host&apos;s income and costs. Entry instructions appear only on the day of a clean.</li>
        <li><b>Guests</b>, and anyone else with the link, can see a guest guide the host has shared.</li>
        <li><b>Booking sites</b> see which dates are taken if the host shares a calendar link. The link doesn&apos;t include guest names.</li>
        <li><b>We</b> can technically see the information in our database. We look only when we need to fix a problem, keep the app secure, help you at your request or follow the law.</li>
        <li><b>Our providers</b>, listed below, handle information for us.</li>
        <li><b>Authorities</b> may receive information if the law requires it.</li>
      </ul>

      <h2>Our providers and where information is kept</h2>
      <ul>
        <li><b>Supabase</b> stores the database, photos and files in Sydney, and handles sign-in.</li>
        <li><b>Vercel</b> runs the app, mainly from Sydney.</li>
        <li><b>Google (Gmail)</b> sends sign-in codes and emails, and runs the Gmail connection for hosts who turn it on.</li>
        <li><b>Apple, Google and other browser makers</b> deliver notifications, if you turn them on.</li>
        <li><b>Anthropic (Claude)</b> helps us build and fix the app, and may process information when we use it to solve a problem.</li>
      </ul>
      <p>The main database is in Australia, but these companies also operate overseas, including in the United States. Information may be handled there, for example when an email is sent or a provider gives support.</p>

      <h2>How we protect it</h2>
      <p>Information is encrypted when it travels between your device and the app. Database rules keep each host&apos;s information separate, and photos, receipts and invoices are in private storage. People sign in with a code sent to their email, so we don&apos;t hold passwords.</p>
      <p>No system is completely secure. If a data breach is likely to cause you serious harm, we&apos;ll tell you promptly, explain what happened and what you can do, and notify the regulator where the law requires it.</p>

      <h2>How long we keep it</h2>
      <p>We keep information while the host uses the app. A host can delete everything saved for their homes with <b>Reset the app</b> in Settings. This can&apos;t be undone, and hosts should first download any records they need for tax.</p>
      <p>A reset doesn&apos;t delete the sign-in email address. To close an account completely, <Contact />, and we&apos;ll delete it within 30 days, unless the law requires us to keep something. Copies held in our providers&apos; backups and logs may last a little longer before they are removed.</p>
      <p>Invoices a cleaner has sent stay in the host&apos;s records after the cleaner is removed, because the host may need them for tax.</p>

      <h2>Your choices and rights</h2>
      <p>You can ask us for a copy of your information, or ask us to correct or delete it. To ask, <Contact />. We&apos;ll answer within 30 days. We may need to check who you are first, and we&apos;ll tell you if there is a reason we can&apos;t do what you ask.</p>
      <p>Hosts can change most information in the app. Guests and cleaners can also ask the host directly.</p>
      <p>Hosts are responsible for having permission to add other people&apos;s information, and for telling guests and cleaners how it is used.</p>

      <h2>Questions and complaints</h2>
      <p>To make a complaint, <Contact /> and tell us what happened. We&apos;ll confirm we have it within 7 days and aim to answer it within 30 days.</p>
      <p>If you&apos;re not happy with our answer, you can contact the <a href="https://www.oaic.gov.au/privacy/privacy-complaints">Office of the Australian Information Commissioner</a>.</p>

      <h2>Changes to this policy</h2>
      <p>We&apos;ll update this page when the app or our providers change. If a change affects you in an important way, we&apos;ll tell you in the app or by email before it takes effect.</p>
    </main>
  );
}
