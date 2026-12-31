import { siteConfig } from "@/config/site";

/** Plain text pages about the site itself. */
export function ProsePage({
  kicker,
  title,
  lead,
  children,
}: {
  kicker: string;
  title: string;
  lead: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <p className="mb-3 inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 font-mono text-xs text-muted-foreground">
        {kicker}
      </p>
      <h1 className="text-4xl font-extrabold sm:text-5xl">{title}</h1>
      <p className="mt-4 text-lg text-pretty text-muted-foreground">{lead}</p>
      <div className="mt-10 space-y-10 leading-relaxed [&_h2]:mb-3 [&_h2]:text-2xl [&_h2]:font-bold [&_li]:ml-5 [&_li]:list-disc [&_ul]:mt-3 [&_ul]:space-y-2">
        {children}
      </div>
    </div>
  );
}

export function ContactLine() {
  return siteConfig.contact ? (
    <p>
      Write to{" "}
      <a
        href={`mailto:${siteConfig.contact}`}
        className="font-medium text-primary underline underline-offset-4"
      >
        {siteConfig.contact}
      </a>
      .
    </p>
  ) : (
    <p>No contact address has been published yet.</p>
  );
}
