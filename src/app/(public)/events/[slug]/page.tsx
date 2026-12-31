import { SectionArticle, sectionArticleMetadata } from "@/components/content/section-pages";

export function generateMetadata({ params }: PageProps<"/events/[slug]">) {
  return sectionArticleMetadata("events", params);
}

export default function EventsArticlePage({ params }: PageProps<"/events/[slug]">) {
  return <SectionArticle section="events" params={params} />;
}
