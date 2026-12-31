import { SectionListing, sectionCopy } from "@/components/content/section-pages";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({ ...sectionCopy.people, path: "/people" });

export default function PeoplePage() {
  return <SectionListing section="people" />;
}
