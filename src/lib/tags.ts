export const BLOG_TAGS = [
  'AI',
  'Backend',
  'Career',
  'DevOps',
  'Engineering',
  'Fundamentals',
  'JavaScript',
  'Linux',
  'Security',
  'System Design',
  'Tooling',
  'Web',
] as const

export type BlogTag = (typeof BLOG_TAGS)[number]

const TAG_RULES: ReadonlyArray<{ tag: BlogTag; pattern: RegExp }> = [
  {
    tag: 'AI',
    pattern:
      /\b(ai|llm|llms|agent|agents|subagent|claude|openai|gemini|gpt|model)\b/i,
  },
  {
    tag: 'JavaScript',
    pattern:
      /\b(javascript|js|typescript|ts|node\.?js|ecmascript|promise|callback|mutability|oop|oops)\b/i,
  },
  {
    tag: 'Backend',
    pattern:
      /\b(backend|api|apis|server|express|webhook|webhooks|serialization|json|yaml|toml|database|sql|redis|env|environment variables)\b/i,
  },
  {
    tag: 'DevOps',
    pattern:
      /\b(devops|docker|container|ci\/cd|continuous integration|continuous delivery|continous deployment|deployment|pipeline|aws|cloud)\b/i,
  },
  {
    tag: 'Linux',
    pattern: /\b(linux|ubuntu|wsl|operating systems?|bash|shell)\b/i,
  },
  {
    tag: 'Security',
    pattern:
      /\b(security|auth|authentication|oauth|ssh|gpg|gdpr|cookie|cookies|privacy|encryption)\b/i,
  },
  {
    tag: 'Tooling',
    pattern:
      /\b(tooling|developer tools|git|github|version control|prettier|eslint|lint|formatting|package manage\w*|npm|yarn|pnpm|bun|cli)\b/i,
  },
  {
    tag: 'Web',
    pattern:
      /\b(web|web development|html|css|browser|http|internet|frontend|website)\b/i,
  },
  {
    tag: 'Fundamentals',
    pattern:
      /\b(fundamentals|algorithm|algorithms|big o|data structures?|computer science|programming)\b/i,
  },
  {
    tag: 'Career',
    pattern:
      /\b(career|motivation|psychology|mindset|learning|productivity)\b/i,
  },
  {
    tag: 'System Design',
    pattern:
      /\b(system design|systems design|distributed systems?|scalability|scalable|high availability|fault toleran\w*|idempoten\w*|outbox|message queue|event driven|microservices?|load balanc\w*|rate limit\w*|caching|sharding|replication|consistency|reliability|software design|software architecture)\b/i,
  },
  {
    tag: 'Engineering',
    pattern:
      /\b(engineering|software engineering|software craft|architecture|best practices|codebase|guides?)\b/i,
  },
]

export function normalizeTags(
  rawTags: readonly string[],
  maxTags = 3
): BlogTag[] {
  const matched = new Set<BlogTag>()

  for (const raw of rawTags) {
    const cleaned = String(raw).replace(/-/g, ' ').trim()
    if (!cleaned) continue

    const exact = BLOG_TAGS.find(
      (tag) => tag.toLowerCase() === cleaned.toLowerCase()
    )
    if (exact) {
      matched.add(exact)
      continue
    }

    for (const rule of TAG_RULES) {
      if (rule.pattern.test(cleaned)) {
        matched.add(rule.tag)
      }
    }
  }

  const result = Array.from(matched).slice(0, maxTags)
  return result.length > 0 ? result : ['Engineering']
}
