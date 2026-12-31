import { SectionArticle, sectionArticleMetadata } from "@/components/content/section-pages";

export function generateMetadata({ params }: PageProps<"/civilizations/[slug]">) {
  return sectionArticleMetadata("civilizations", params);
}

export default function CivilizationsArticlePage({ params }: PageProps<"/civilizations/[slug]">) {
  return <SectionArticle section="civilizations" params={params} />;
}
