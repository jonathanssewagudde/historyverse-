import { PageCounter } from "@/components/analytics/page-counter";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";

export default function PublicLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SiteHeader />
      {/* At least one screen tall, so the footer does not appear and jump while content streams in. */}
      <main id="main" className="flex min-h-svh flex-1 flex-col">
        {children}
      </main>
      <SiteFooter />
      <PageCounter />
    </>
  );
}
