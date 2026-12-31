import type { Metadata } from "next";

import { ContinentGrid } from "@/components/home/continent-grid";
import { EraTimeline } from "@/components/home/era-timeline";
import { ExploreWorld } from "@/components/home/explore-world";
import { FeaturedStories } from "@/components/home/featured-stories";
import { Hero } from "@/components/home/hero";
import { LatestDocumentaries } from "@/components/home/latest-documentaries";
import { LatestStories } from "@/components/home/latest-stories";
import { LiveTopics } from "@/components/home/live-topics";
import { PopularSearches } from "@/components/home/popular-searches";
import { Section } from "@/components/home/section";
import { TechGrid } from "@/components/home/tech-grid";
import { TodayInHistory } from "@/components/home/today-in-history";
import { TopicRail } from "@/components/home/topic-rail";
import { JsonLd } from "@/components/seo-json-ld";
import {
  africanKingdoms,
  ancientCivilizations,
  continents,
  famousFigures,
  featuredStories,
  historicalMysteries,
  monarchs,
  suggestedSearches,
  technologyTopics,
  worldLeaders,
} from "@/content/homepage";
import { websiteJsonLd } from "@/lib/seo/json-ld";

/**
 * Public homepage. Sections are ordered as in the product specification. Topic
 * sections show planned subjects (name and region only), linked once an article is published;
 * data-driven sections show honest empty states. See src/content/homepage.ts for the editorial rule.
 */
export const metadata: Metadata = { alternates: { canonical: "/" } };

export default function HomePage() {
  return (
    <>
      <JsonLd data={websiteJsonLd()} />
      <Hero />

      <Section
        id="featured"
        eyebrow="featured drops"
        emoji="✦"
        title="Featured Historical Stories"
        description="Flagship projects, each with a sourced article, archival media and a documentary."
      >
        <LiveTopics
          names={featuredStories.map((s) => s.subject)}
          render={(paths) => <FeaturedStories stories={featuredStories} paths={paths} />}
        />
      </Section>

      <Section
        id="today"
        eyebrow="on this day"
        emoji="📅"
        title="Today in History"
        action={{ title: "Pick another day", href: "/today-in-history", milestone: 14 }}
      >
        <TodayInHistory />
      </Section>

      <Section
        id="explore-world"
        eyebrow="atlas mode"
        emoji="🗺️"
        title="Explore the World"
        description="Every country and territory, its ancient societies, kingdoms, independence movements and modern history."
      >
        <ExploreWorld />
      </Section>

      <Section
        id="ancient-civilizations"
        eyebrow="the OGs"
        emoji="🏛️"
        title="Ancient Civilizations"
        action={{ title: "All civilizations", href: "/civilizations", milestone: 5 }}
      >
        <LiveTopics
          names={ancientCivilizations.map((t) => t.name)}
          render={(paths) => (
            <TopicRail topics={ancientCivilizations} label="Ancient civilizations" paths={paths} />
          )}
        />
      </Section>

      <Section
        id="monarchs"
        eyebrow="crown check"
        emoji="👑"
        title="Kings and Queens"
        description="Monarchs, emperors, sultans and traditional rulers, with their dynasties and documented family trees."
        action={{ title: "All monarchs", href: "/monarchs", milestone: 5 }}
      >
        <LiveTopics
          names={monarchs.map((t) => t.name)}
          render={(paths) => <TopicRail topics={monarchs} label="Kings and queens" paths={paths} />}
        />
      </Section>

      <Section
        id="leaders"
        eyebrow="heads of state"
        emoji="🎙️"
        title="Presidents and World Leaders"
        description="Presidents, prime ministers, independence leaders and revolutionaries: their terms, policies and legacies."
        action={{ title: "All presidents", href: "/presidents", milestone: 5 }}
      >
        <LiveTopics
          names={worldLeaders.map((t) => t.name)}
          render={(paths) => (
            <TopicRail topics={worldLeaders} label="Presidents and world leaders" paths={paths} />
          )}
        />
      </Section>

      <Section
        id="african-kingdoms"
        eyebrow="collection"
        emoji="🌍"
        title="Great African Kingdoms"
        description="Kingdoms and empires across the continent, from the Horn of Africa to the Great Lakes, the Sahel and the south."
        action={{ title: "All kingdoms", href: "/kingdoms", milestone: 5 }}
      >
        <LiveTopics
          names={africanKingdoms.map((t) => t.name)}
          render={(paths) => (
            <TopicRail topics={africanKingdoms} label="Great African kingdoms" paths={paths} />
          )}
        />
      </Section>

      <Section
        id="mysteries"
        eyebrow="unsolved"
        emoji="👀"
        title="Historical Mysteries"
        description="Unresolved questions, presented with the evidence and the competing interpretations side by side."
      >
        <LiveTopics
          names={historicalMysteries.map((t) => t.name)}
          render={(paths) => (
            <TopicRail topics={historicalMysteries} label="Historical mysteries" paths={paths} />
          )}
        />
      </Section>

      <Section
        id="figures"
        eyebrow="main characters"
        emoji="⭐"
        title="Famous Historical Figures"
        action={{ title: "All people", href: "/people", milestone: 5 }}
      >
        <LiveTopics
          names={famousFigures.map((t) => t.name)}
          render={(paths) => (
            <TopicRail topics={famousFigures} label="Famous historical figures" paths={paths} />
          )}
        />
      </Section>

      <Section
        id="technology"
        eyebrow="how we got here"
        emoji="⚡"
        title="History of Technology"
        description="How the inventions around us came to be."
        action={{ title: "All stories", href: "/stories", milestone: 15 }}
      >
        <LiveTopics
          names={technologyTopics.map((t) => t.name)}
          render={(paths) => <TechGrid items={technologyTopics} paths={paths} />}
        />
      </Section>

      <Section
        id="timeline"
        eyebrow="zoom out"
        emoji="🔭"
        title="Interactive World Timeline"
        action={{ title: "Open the timeline", href: "/timeline", milestone: 13 }}
      >
        <EraTimeline />
      </Section>

      <Section id="continents" eyebrow="pick a continent" emoji="🧭" title="Explore by Continent">
        <ContinentGrid items={continents} />
      </Section>

      <Section
        id="documentaries"
        eyebrow="now streaming"
        emoji="🎬"
        title="Latest Documentaries"
        action={{ title: "All documentaries", href: "/documentaries", milestone: 12 }}
      >
        <LatestDocumentaries
          level="h3"
          limit={3}
          empty="The first HISTORYVERSE documentary, on the Buganda Kingdom, is planned. Documentaries appear here only after editorial review and approval, with their sources and image licences credited."
        />
      </Section>

      <Section id="popular-searches" eyebrow="start here" emoji="🔎" title="Popular Searches">
        <PopularSearches suggestions={suggestedSearches} />
      </Section>

      <Section id="recent" eyebrow="fresh drops" emoji="✨" title="Recently Published Stories">
        <LatestStories limit={3} />
      </Section>
    </>
  );
}
