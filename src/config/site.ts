export interface NavItem {
  label: string
  href: string
}

export type SocialIconId =
  'gmail' | 'github' | 'linkedin' | 'x' | 'medium' | 'substack'

export interface SocialLink {
  id: SocialIconId
  label: string
  href: string
  handle: string
}

export interface ExperienceItem {
  company: string
  role: string
  period: string
  summary?: string
  highlights?: readonly string[]
}

export interface EducationItem {
  institution: string
  degree: string
  period: string
  note?: string
}

export interface CertificationItem {
  title: string
  issuer: string
  verifyUrl?: string
}

export interface TechStackGroup {
  category: string
  items: readonly string[]
}

export const siteConfig = {
  /** Fallback origin when Astro.site is unavailable */
  siteUrl: 'https://rowlandmomoh.com',
  /** Primary name displayed in hero and metadata */
  name: 'Rowland Momoh',
  /** X / Twitter handle for card attribution */
  xHandle: '@rolex_devv',
  /** Greeting line above name on the home page */
  greeting: "Hello, I'm Rowland Momoh.",
  /** Role / concise identity line */
  role: 'Fullstack Software Developer & Writer',
  /** Location shown on the about page */
  location: 'Abuja, Nigeria',
  /** Structured location fields for JSON-LD */
  address: {
    locality: 'Abuja',
    countryCode: 'NG',
  },
  /** Headline statement shown in the hero on the home page */
  headline:
    "I turn ideas into thoughtful products people enjoy using. Tell me what you want to build and I'll handle the engineering.",
  /** Brief about statement animated on scroll on the home page */
  aboutStatement:
    'I build web apps with TypeScript, React, Next.js, SvelteKit, and Node.js, using modern AI workflows without letting the tools do the thinking for me. I care deeply about what I build, hate slop, and bring the human taste and judgment a good product needs.',
  /** Short intro description for SEO metadata */
  description:
    'Full-stack developer and writer. Building clean, thoughtful web products with modern technologies and sharing what I learn along the way.',
  /** Feed description shared between /rss and /rss.xml */
  rssDescription:
    'Practical guides and honest opinions on software fundamentals, web development, AI agents, and career.',
  /** Primary contact email */
  email: 'contact@rowlandmomoh.com',
  /**
   * Optional link to your resume PDF (e.g. '/resume.pdf' once added to public/,
   * or an external URL). When set, a Resume link appears in Experience, About,
   * and the Home contact section.
   */
  resumeUrl: '/Rowland_Momoh_Resume_Software_Developer.pdf',
  /**
   * Optional Medium username (without '@').
   * When set, build-time RSS sync pulls your latest Medium stories from
   * https://medium.com/feed/@<username> and merges them with local MDX posts.
   * Leave empty ('') to use local/curated entries in src/content/blog/ only.
   */
  mediumUsername: 'rowleks',
  /**
   * Native comments backed by Cloudflare Workers + D1 + Turnstile.
   */
  comments: {
    apiUrl: 'https://api.rowlandmomoh.com',
    turnstileSitekey: '0x4AAAAAAGXXkDtomXxQPkX6',
  },
  /** Cookie-free Cloudflare Web Analytics beacon token */
  analytics: {
    cloudflareToken: 'c426511d95a449b5bc2020e6a6bb8b83',
  },
  /** Primary site navigation */
  nav: [
    { label: 'home', href: '/' },
    { label: 'projects', href: '/projects' },
    { label: 'blog', href: '/blog' },
    { label: 'about', href: '/about' },
  ] satisfies NavItem[],
  /** Professional experience shown on the Home page timeline */
  experience: [
    {
      company: 'DLHO Solutions',
      role: 'Frontend Engineer · Abuja, Nigeria',
      period: 'Oct 2025 — May 2026',
      summary:
        'Worked on internal tools and product interfaces, keeping the UI consistent, data-heavy views fast, and the codebase reliable as it grew.',
      highlights: [
        'Accelerated feature delivery and kept the UI consistent across screens by building reusable React and Next.js components.',
        'Helped internal teams search and work through large datasets quickly by delivering responsive, paginated admin dashboards.',
        'Cut redundant network requests and kept data-heavy views snappy by adding caching across REST and GraphQL APIs with TanStack Query and Apollo Client.',
        'Caught regressions earlier and made the codebase safer to change by raising automated test coverage from 70% to 90%.',
        'Supported dependable releases through code reviews and close collaboration with backend and DevOps teams on CI pipelines and AWS deployments.',
      ],
    },
    {
      company: 'HiiT PLC',
      role: 'Web Developer Instructor · Abuja, Nigeria',
      period: 'Feb 2025 — Aug 2025',
      summary:
        'Taught and mentored interns and junior developers, helping them go from web fundamentals to writing clean code they could collaborate on in real teams.',
      highlights: [
        'Guided trainees to write clearer, more maintainable frontend code through hands-on coaching in HTML, CSS, JavaScript, and React.',
        'Prepared junior developers to collaborate effectively on shared repositories by teaching practical Git workflows and code-quality habits.',
      ],
    },
  ] satisfies ExperienceItem[],
  /** Education shown on the About page */
  education: [
    {
      institution: 'Brigham Young University-Idaho',
      degree: 'B.Sc., Software Development',
      period: '2025 — 2027 (in progress)',
      note: 'GPA 4.00',
    },
    {
      institution: 'Kogi State University, Anyingba',
      degree: 'B.Ed., Mathematics',
      period: '2016 — 2020',
    },
  ] satisfies EducationItem[],
  /** Certifications shown on the About page */
  certifications: [
    {
      title: 'Full Stack Open',
      issuer: 'University of Helsinki',
      verifyUrl:
        'https://studies.cs.helsinki.fi/stats/api/certificate/fullstackopen/en/3cb119ff014ea01d66055fced398a879',
    },
    {
      title: 'Web & Computer Programming Certificate',
      issuer: 'BYU-Idaho',
      verifyUrl:
        'https://www.michaelsutter.com/ediploma?fn=diplomastatuscheck&key=02000000ba4a9eab2e51d9c69790cc1ea98b1b98539ca6d510169744fb8c069d475ff234463380aef96d37b0fff221e2060c2bc18ad7b725ec066069bab081ba65e0d987',
    },
    {
      title: 'Google IT Support Professional Certificate',
      issuer: 'Coursera',
      verifyUrl: 'https://coursera.org/verify/professional-cert/LBZETFQTSW6K',
    },
  ] satisfies CertificationItem[],
  /** Tech stack displayed on the About page */
  techStack: [
    {
      category: 'Frontend',
      items: [
        'JavaScript',
        'TypeScript',
        'React',
        'React Native',
        'Next.js',
        'SvelteKit',
        'Tailwind CSS',
      ],
    },
    {
      category: 'Backend & Data',
      items: [
        'Node.js',
        'Express.js',
        'REST & GraphQL',
        'PostgreSQL',
        'MongoDB',
        'SQLite',
        'Redis',
        'Prisma',
        'Drizzle ORM',
        'C#',
        'Python',
      ],
    },
    {
      category: 'Testing & Tooling',
      items: [
        'Jest',
        'React Testing Library',
        'Playwright',
        'Pytest',
        'TanStack Query',
        'Redux Toolkit',
        'Git',
        'GitHub Actions',
        'Docker',
        'AWS',
      ],
    },
    {
      category: 'AI Workflow',
      items: [
        'Vercel AI SDK',
        'Claude Code',
        'Antigravity',
        'Codex',
        'OpenCode',
      ],
    },
  ] satisfies TechStackGroup[],
  /** Contact & social profiles rendered as monochrome icons */
  socials: [
    {
      id: 'gmail',
      label: 'Gmail',
      href: 'mailto:contact@rowlandmomoh.com',
      handle: 'contact@rowlandmomoh.com',
    },
    {
      id: 'github',
      label: 'GitHub',
      href: 'https://github.com/rowleks',
      handle: 'github.com/rowleks',
    },
    {
      id: 'linkedin',
      label: 'LinkedIn',
      href: 'https://linkedin.com/in/rowland-momoh',
      handle: 'linkedin.com/in/rowland-momoh',
    },
    {
      id: 'x',
      label: 'X (Twitter)',
      href: 'https://x.com/rolex_devv',
      handle: '@rolex_devv',
    },
    {
      id: 'medium',
      label: 'Medium',
      href: 'https://medium.com/@rowleks',
      handle: 'medium.com/@rowleks',
    },
    {
      id: 'substack',
      label: 'Substack',
      href: 'https://substack.com/@rowleks',
      handle: 'substack.com/@rowleks',
    },
  ] satisfies SocialLink[],
} as const
