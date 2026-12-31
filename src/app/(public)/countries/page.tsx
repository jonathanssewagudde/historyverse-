import { SectionListing, sectionCopy } from "@/components/content/section-pages";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({ ...sectionCopy.countries, path: "/countries" });

export default function CountriesPage() {
  return <SectionListing section="countries" />;
}
