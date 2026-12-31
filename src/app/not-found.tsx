import { Lost } from "@/components/site/lost";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="flex flex-1 flex-col">
        <Lost />
      </main>
      <SiteFooter />
    </>
  );
}
