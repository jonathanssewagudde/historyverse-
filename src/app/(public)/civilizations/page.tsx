import { SectionListing, sectionCopy } from "@/components/content/section-pages";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({ ...sectionCopy.civilizations, path: "/civilizations" });

export default function CivilizationsPage() {
  return <SectionListing section="civilizations" />;
}
