import Link from "next/link";

import { ContactLine, ProsePage } from "@/components/site/prose-page";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "Privacy",
  description: "What HISTORYVERSE keeps about readers, for how long, and what it never records.",
  path: "/privacy",
});

const link = "font-medium text-primary underline underline-offset-4";

/** Describes what the code does. Change this page together with the behaviour it describes. */
export default function PrivacyPage() {
  return (
    <ProsePage
      kicker="your data"
      title="Privacy"
      lead="You can read everything here without an account. There are no ads, no tracking cookies and no visitor profiles."
    >
      <section>
        <h2>If you just read</h2>
        <ul>
          <li>
            We count how often each page is opened per day, which sites visits came from, and what
            was searched for. These are totals: no address, device or visitor number is stored with
            them, and they are deleted after 400 days.
          </li>
          <li>
            Searches that look like an email address, link or phone number are not counted. Searches
            used fewer than three times are deleted after 30 days.
          </li>
          <li>
            If your browser sends &ldquo;Do Not Track&rdquo; or &ldquo;Global Privacy
            Control&rdquo;, your visit is not counted at all.
          </li>
          <li>
            Your network address is held in memory for a short time to stop floods of requests. The
            company that hosts the site may keep its own access logs.
          </li>
          <li>
            Your language, theme and text size are saved in your own browser and not sent to us.
          </li>
        </ul>
      </section>

      <section>
        <h2>Ask History</h2>
        <p>
          Your question is not stored or logged; only how it was answered is counted. Answers
          usually quote our articles and are made on our own server. If an outside AI service is
          switched on, your question and the matching passages are sent to it to write the answer,
          without your name or address, and the answer is labelled as written by AI. Please leave
          personal details out of questions.
        </p>
      </section>

      <section>
        <h2>If you make an account</h2>
        <ul>
          <li>
            We keep your name, email address, what you write about yourself, and your password in a
            scrambled form that cannot be read back. If you sign in with Google, we keep the account
            number Google gives us instead of a password.
          </li>
          <li>
            One cookie keeps you signed in, for up to 14 days. With it we store the network address
            and browser name of the sign-in; both are deleted after it expires.
          </li>
          <li>
            Your saved articles, collections and followed topics are visible only to you. Reading
            history is off until you switch it on, and switching it off deletes it.
          </li>
          <li>
            A security log notes when accounts are created, signed in to or deleted, by an account
            number only. For our editors it also holds their email address. It is permanent, so that
            nobody can cover up a change.
          </li>
          <li>We send no email and share account data with nobody.</li>
        </ul>
      </section>

      <section>
        <h2>Corrections you send</h2>
        <p>
          Your message is kept with the article&apos;s records and seen by editors. If you delete
          your account, the message stays but is no longer linked to you.
        </p>
      </section>

      <section>
        <h2>Other companies</h2>
        <p>
          Documentaries play from YouTube. Nothing is loaded from there until you press play; after
          that, Google&apos;s privacy policy applies. If you use &ldquo;Continue with Google&rdquo;,
          Google learns that you signed in here. The map may load its background from a map service.
          &ldquo;Listen&rdquo; uses your browser&apos;s own voices; some browsers send the article
          text to their maker to speak it.
        </p>
      </section>

      <section>
        <h2>See or delete your data</h2>
        <p>
          On{" "}
          <Link href="/profile" className={link}>
            your profile
          </Link>{" "}
          you can download everything kept about your account, correct it, or delete the account at
          once. Copies in our backups are overwritten as the backups expire.
        </p>
      </section>

      <section>
        <h2>Questions</h2>
        <ContactLine />
      </section>
    </ProsePage>
  );
}
