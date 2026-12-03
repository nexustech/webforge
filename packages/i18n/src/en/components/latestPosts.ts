/**
 * The latest-posts family (`catalogue/latest-posts.tsx`): Latest posts, the Blog's newest posts on
 * any page (6.10b), and the Blog's own pages the export writes with it.
 */
export const latestPosts = {
  "section.latestPosts": "Latest posts",
  "category.blog": "Blog",
  "starter.latestPostsTitle": "Latest posts",
  "field.latestPostsLayout.cards": "Cards",
  "field.latestPostsLayout.list": "List",
  "field.latestPostsCount": "Number of posts",
  // words: the posts' pictures, a blog post's picture as the glossary has it
  "field.latestPostsPicture": "Show pictures",
  "field.latestPostsDate": "Show dates",
  "field.latestPostsSummary": "Show summaries",
  "field.latestPostsAll": "Link to all posts",
  // On the website, in the site's words.
  "siteText.noPosts": "No posts yet.",
  "siteText.allPosts": "All posts",
  "siteText.newerPosts": "Newer posts",
  "siteText.olderPosts": "Older posts",
  "siteText.postPages": "More posts",
  "siteText.postsTagged": "Posts tagged '{tag}'",
  "siteText.blogPage": "{name}, page {page}",
} as const;
