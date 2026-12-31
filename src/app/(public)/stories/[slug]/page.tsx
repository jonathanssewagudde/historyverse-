import { SectionArticle, sectionArticleMetadata } from "@/components/content/section-pages";

export function generateMetadata({ params }: PageProps<"/stories/[slug]">) {
  return sectionArticleMetadata("stories", params);
}

export default function StoriesArticlePage({ params }: PageProps<"/stories/[slug]">) {
  return <SectionArticle section="stories" params={params} />;
}
