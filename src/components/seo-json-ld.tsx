import { serializeJsonLd, type JsonLd as Data } from "@/lib/seo/json-ld";

/** Structured data for search engines; `<` is escaped, so text can never close the element. */
export function JsonLd({ data }: { data: Data | Data[] }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}
