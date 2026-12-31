import { SectionListing, peopleListings } from "@/components/content/section-pages";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({ ...peopleListings.presidents, path: "/presidents" });

export default function PresidentsPage() {
  return <SectionListing section="presidents" />;
}
