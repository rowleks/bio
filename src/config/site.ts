export interface NavItem {
  label: string;
  href: string;
}

export type SocialIconId = "gmail" | "github" | "linkedin" | "x" | "medium" | "substack";

export interface SocialLink {
  id: SocialIconId;
  label: string;
  href: string;
  handle: string;
}

export interface ExperienceItem {
  company: string;
  role: string;
  period: string;
  summary?: string;
}

export interface TechStackGroup {
  category: string;
  items: readonly string[];
}

export const siteConfig = {
  /** Primary name displayed in hero and metadata */
  name: "Rowland Momoh",
  /** Greeting line above name on the home page */
  greeting: "Hello!",
  /** Role / concise identity line */
  role: "Software Developer & Technical Writer",
  /** Location shown on the about page */
  location: "Abuja, Nigeria",
  /** Portrait image shown on the about page (replace file in public/images/) */
  avatar: "/images/avatar.svg",
  /** Headline statement shown in stark primary ink on the home page */
  headline: "I'm a Software Developer & Writer crafting calm, resilient web products.",
  /** Brief about statement animated on scroll on the home page */
  aboutStatement:
    "Interested in crafting more cohesive product experiences for humans and working holistically across systems and code. That means architecture, interfaces, and writing — turning complex ideas into software that feels quiet, fast, and dependable.",
  /** Short intro description for SEO metadata */
  description:
    "Rowland Momoh — Software Developer & Technical Writer crafting responsive web products, developer tools, and essays on JavaScript, systems, and design.",
  /** Primary contact email */
  email: "momohrowland@gmail.com",
  /**
   * Optional Medium username (without '@').
   * When set, build-time RSS sync pulls your latest Medium stories from
   * https://medium.com/feed/@<username> and merges them with local MDX posts.
   * Leave empty ('') to use local/curated entries in src/content/blog/ only.
   */
  mediumUsername: "",
  /** Primary site navigation */
  nav: [
    { label: "projects", href: "/projects" },
    { label: "blog", href: "/blog" },
    { label: "about", href: "/about" },
  ] satisfies NavItem[],
  /** Experience shown on the Home page timeline (update with your real history) */
  experience: [
    {
      company: "Studio Placeholder",
      role: "Senior Product Engineer",
      period: "2024 — Present",
      summary:
        "Leading frontend architecture and design-system foundations for collaborative web tools.",
    },
    {
      company: "Northstar Systems",
      role: "Frontend Architect",
      period: "2022 — 2024",
      summary:
        "Built resilient client state patterns, performance budgets, and shared UI primitives across product teams.",
    },
    {
      company: "Draftworks Inc",
      role: "Software Engineer",
      period: "2020 — 2022",
      summary:
        "Shipped content-first publishing workflows, developer documentation, and accessible interface components.",
    },
  ] satisfies ExperienceItem[],
  /** Tech stack displayed on the About page */
  techStack: [
    {
      category: "Languages",
      items: ["TypeScript", "JavaScript", "HTML5", "CSS3 / Sass"],
    },
    {
      category: "Frameworks & UI",
      items: ["React", "Next.js", "Vue.js", "Astro", "Tailwind CSS", "GSAP"],
    },
    {
      category: "State & Tooling",
      items: ["TanStack Query", "Zustand", "Node.js", "Git", "GitHub Actions"],
    },
  ] satisfies TechStackGroup[],
  /** Contact & social profiles rendered as monochrome icons */
  socials: [
    {
      id: "gmail",
      label: "Gmail",
      href: "mailto:momohrowland@gmail.com",
      handle: "momohrowland@gmail.com",
    },
    {
      id: "github",
      label: "GitHub",
      href: "https://github.com/rowleks",
      handle: "github.com/rowleks",
    },
    {
      id: "linkedin",
      label: "LinkedIn",
      href: "https://linkedin.com/in/rowland-momoh",
      handle: "linkedin.com/in/rowland-momoh",
    },
    {
      id: "x",
      label: "X (Twitter)",
      href: "https://x.com/Rolexks",
      handle: "@Rolexks",
    },
    {
      id: "medium",
      label: "Medium",
      href: "https://medium.com/@rowleks",
      handle: "medium.com/@rowleks",
    },
    {
      id: "substack",
      label: "Substack",
      href: "https://substack.com/@rowleks",
      handle: "substack.com/@rowleks",
    },
  ] satisfies SocialLink[],
} as const;
