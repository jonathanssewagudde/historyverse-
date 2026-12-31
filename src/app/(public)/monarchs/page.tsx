import { SectionListing, peopleListings } from "@/components/content/section-pages";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({ ...peopleListings.monarchs, path: "/monarchs" });

export default function MonarchsPage() {
  return <SectionListing section="monarchs" />;
}
