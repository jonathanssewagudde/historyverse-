import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { isRouteAvailable } from "@/config/navigation";
import HomePage from "./page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
// Reads the database at request time; covered end to end in e2e/youtube.spec.ts.
vi.mock("@/components/home/latest-documentaries", () => ({ LatestDocumentaries: () => null }));
vi.mock("@/components/home/live-topics", () => ({
  LiveTopics: ({ render }: { render: (paths: Record<string, string>) => React.ReactNode }) =>
    render({}),
}));
vi.mock("@/components/home/popular-searches", () => ({ PopularSearches: () => null }));
vi.mock("@/components/home/latest-stories", () => ({ LatestStories: () => null }));

const specSections = [
  "Featured Historical Stories",
  "Today in History",
  "Explore the World",
  "Ancient Civilizations",
  "Kings and Queens",
  "Presidents and World Leaders",
  "Great African Kingdoms",
  "Historical Mysteries",
  "Famous Historical Figures",
  "History of Technology",
  "Interactive World Timeline",
  "Explore by Continent",
  "Latest Documentaries",
  "Popular Searches",
  "Recently Published Stories",
];

describe("HomePage", () => {
  it("has the specified headline and subheading", () => {
    render(<HomePage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /discover the story of our world/i,
    );
    expect(
      screen.getByText(
        "Every civilization. Every extraordinary life. Every event that shaped humanity.",
      ),
    ).toBeInTheDocument();
  });

  it("renders all fifteen homepage sections in specification order", () => {
    render(<HomePage />);
    const h2s = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(h2s).toEqual(specSections);
  });

  it("does not link to routes that do not exist yet", () => {
    render(<HomePage />);
    for (const link of screen.queryAllByRole("link")) {
      const href = link.getAttribute("href") ?? "";
      expect(href.startsWith("#") || href.startsWith("http") || isRouteAvailable(href), href).toBe(
        true,
      );
    }
  });

  it("says so when nothing is verified for today", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ entries: [] }));
    render(<HomePage />);
    expect(await screen.findByText(/^Nothing verified for \d+ \w+ yet$/)).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
