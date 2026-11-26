import rss from "@astrojs/rss";
import type { APIContext } from "astro";
import { getAllPosts } from "@/lib/blog";
import { siteConfig } from "@/config/site";

export async function GET(context: APIContext) {
  const posts = await getAllPosts();

  return rss({
    title: `${siteConfig.name} — Writing`,
    description: siteConfig.description,
    site: context.site ?? "https://example.com",
    items: posts.map((post) => ({
      title: post.title,
      pubDate: post.pubDate,
      description: post.description,
      link: post.href,
    })),
    customData: "<language>en-us</language>",
  });
}
