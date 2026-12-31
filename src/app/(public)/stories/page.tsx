import { SectionListing, sectionCopy } from "@/components/content/section-pages";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({ ...sectionCopy.stories, path: "/stories" });

export default function StoriesPage() {
  return <SectionListing section="stories" />;
}
