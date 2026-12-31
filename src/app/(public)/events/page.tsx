import { SectionListing, sectionCopy } from "@/components/content/section-pages";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({ ...sectionCopy.events, path: "/events" });

export default function EventsPage() {
  return <SectionListing section="events" />;
}
