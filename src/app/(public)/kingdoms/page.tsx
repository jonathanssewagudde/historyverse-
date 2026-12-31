import { SectionListing, sectionCopy } from "@/components/content/section-pages";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({ ...sectionCopy.kingdoms, path: "/kingdoms" });

export default function KingdomsPage() {
  return <SectionListing section="kingdoms" />;
}
