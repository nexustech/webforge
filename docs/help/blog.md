---

id: blog
title: Your blog
summary: Add a blog, write posts on the page, tag them, list them anywhere, import them, and change the design every post shares.
components: [LatestPosts, PostTags, ShareButtons]
related: [pages, header-and-footer, edit-panel, export, site-settings]
updated: 2026-12-31
---

# Your blog

A **blog** holds your news, offers and stories. Each **post** is a page of your site that you write on the page, like any other. The blog's **design** is drawn above and below every post: its title, date and picture at the top, and its tags, share buttons and a button back to your Home page at the bottom.

## Adding a blog

In the **Site** panel, click **+** (**Add Page**) and choose **Blog**. {appName} adds the blog, with a first post to show you how a post looks, and opens it. It also adds the blog to your menu, linking to the blog's own page of posts: after your pages if the menu follows them, or at its end if you've changed the menu yourself.

The **Pages** list shows your blog as a group of its own, under its name, with your posts newest first. A site has one blog.

## Writing a post

Click **+** beside the blog's name (**New Post**) to add a post dated today. Its **…** menu has **New Post** too, and **Import Posts…** (see [Importing posts](#importing-posts)). Then write it on the page, as on any page: type in its text, and add sections and elements from the **Add** panel.

Each post's address is in the blog's folder, such as `blog/spring-opening.html`. Renaming a post changes its address, as for any page.

Drafted your post elsewhere in Markdown? Paste it into the post's text: headings, **bold**, _italic_, links, lists and quotations keep their shape. A heading becomes a bold line, as text on your pages has no headings of its own. A quotation (lines that start with `>`) has a line at its side. To make one of its paragraphs ordinary text, click at its start and press **Backspace**. A quotation copied from a web page or an email is pasted as ordinary text. For a new one, add a [Quote](elements.md#quote).

### A post's date, summary, picture and tags

Open the post's **…** menu and choose **Page Settings…**. On its **General** tab, under its **Title**:

- **Date:** the day of the post. Posts are listed newest first.
- **Summary:** a sentence or two about the post.
- **Picture:** an image from **Media**, which the design shows at the top of the post. It's also the image shown when someone shares the post, unless you choose another **Share image**.
- **Tags:** words that group your posts, separated by commas: _Opening times, News_. Each tag gets a page listing its posts, and **Post tags** in the design links to them.

Click **Save** to keep them, as one step you can undo.

## The blog's design

The sections above and below each post are the blog's design, shared by every post. Click one of its elements on any post to change it: a banner over the page says _Editing the design of “Blog”: changes show on all 3 posts_. Each change is one step you can undo, such as _Edited the design of “Blog”_.

The design's elements show each post's own **Title**, **Date** and **Picture**. In the **Edit** panel, **Text shows** (or **Image shows**) chooses what an element shows: its own text, or one of the post's fields, such as _The post's Summary_. An empty field shows a faint hint on the page, saying where to fill it in, and nothing on your website.

You can't add, move or delete the design's sections themselves. A post that hides the Header or Footer (Page Settings) still shows the design.

## Latest posts on any page

Add **Latest posts** from the **Add** panel (under _Blog_) to show your newest posts on any page, such as your Home page. In the **Edit** panel:

- **Layout:** _Cards_, with each post's picture, or a _List_ of titles and dates.
- **Number of posts:** 3, 6, 9 or 12.
- **Show pictures**, **Show dates** and **Show summaries**.
- **Link to all posts:** a link to your blog's own page, which lists every post.

On the page you're editing, Latest posts shows your posts as they are, drafts too. Your website shows only published ones.

## Post tags

**Post tags** (under _Blog_ in the **Add** panel) shows a post's tags, each a link to the page listing the posts with that tag. It belongs in the blog's design, where it shows each post's own tags; a new blog's design has it below the post. On a page that isn't a post it shows nothing.

## Share buttons

**Share buttons** (under _Blog_ in the **Add** panel) lets visitors share a post: under _Share this post_, links to share it by **Email**, **WhatsApp**, **Facebook**, **X** or **LinkedIn**. Like Post tags, it belongs in the blog's design. A blog you add now has it below each post, under the tags; a blog you added before doesn't, so add it to the design if you'd like it, or delete it from the design if you wouldn't.

- Each link carries the post's address and nothing else. They're plain links: nothing loads from those sites, and nothing tracks your visitors, until someone clicks one.
- **It needs your site's web address** ([Site Settings › Web address](site-settings.md#web-address)), as a share needs a whole address. Until you add it, your website shows no share buttons, and the page you're editing shows a hint saying so.
- The words _Share this post_ and _Email_ are in your site's language. The sites keep their own names.

## Importing posts

To bring in posts you wrote elsewhere, open the **…** menu beside the blog's name and choose **Import Posts…**, then choose one or more files:

- **Markdown files** (`.md`): each file is a post. Its title is the `title:` in the front matter at its top, else its first heading, else its file's name. The front matter can also give its `date:` (such as `2026-03-01`), `summary:` (or `description:`) and `tags:`.
- **A CSV file** (`.csv`), as a spreadsheet saves it: each row is a post, under a first row naming the columns `title`, `date`, `summary`, `tags` and `body`, the post's text in Markdown.

Quotations in your posts stay quotations, with a line at their side (see [Writing a post](#writing-a-post)).

A post without a title is left out, and one without a date is dated today. All the posts come in as one step you can undo, such as _Imported 12 posts_, and a notice says where they are: in **Pages**, under your blog's name. You can choose up to 200 files at once, each up to 1 MB.

## Renaming your blog

Call your blog what suits you, such as _News_ or _Journal_: open the **…** menu beside its name and choose **Rename…**. Its new name shows in the **Pages** list and in the banner over its design. Renaming it is one step you can undo.

When the new name would give your posts a new folder, such as `news/` for _News_, **Move its posts to a folder of the new name** is offered:

- **Before you've published your site,** it's ticked: your posts move to the new folder.
- **Once your site has been published,** it isn't ticked, so your posts keep their addresses. Tick it to move them anyway: links and search results that use the old addresses go on to the new ones, as when you rename a page (see [Keeping old addresses working](pages.md#keeping-old-addresses-working)).

If another folder of your site has the name already, the posts go to one with a number, such as `news-2/`. Your blog's own pages, its list of posts and its tag pages, move with them, and their old addresses go on to them too. Its feed moves as well, but a feed's old address can't send readers on: those who follow it in an app need its new address.

A blog with no posts can be deleted from the same menu: choose **Delete…**, then **Delete Blog**. Its design and its page of posts go with it, and it leaves the menu; **Undo** brings it all back. With **Ask before changes that reach beyond this page** in [Settings](settings.md#interface) off, the menu says **Delete**, and the blog goes at once, with a message that says what went with it and offers **Undo**.

## What a post can't do

A post is always in the blog's folder, so **Move to Folder** isn't offered for it, and posts are listed by date, so they aren't moved up or down. A post can't be the Home page. The menu doesn't list posts by itself; to put one in it, add it to the menu yourself (see [The menu](pages.md#the-menu)). **Duplicate** makes another post of the same blog.

Like any page, a post can be a **Draft**, kept off your website until you publish it. See [Draft pages](pages.md#draft-pages).

## On your website

Export and Publish write each post as its own page, in the blog's folder, with the design around it. The date is written out in your site's language, such as _10 November 2026_.

Each post also tells search engines it's a blog post, in a form they read: its title, date, summary and picture, the day you last changed it, and your business as its publisher (or you, on a personal site). Nothing extra to fill in; what a post doesn't have is left out. A post kept from search engines has none.

They also write your blog's own pages, with your Header and Footer:

- **`blog/index.html`** lists your posts, ten a page, newest first, with **Older posts** and **Newer posts** links to `blog/page/2.html` and on. **All posts** in Latest posts goes here, as does the blog's item in your menu. Any link can go here too: in the link dialog, choose _Blog (all posts)_ under **Page**.
- **`blog/tag/opening-times.html`** lists the posts with that tag, one page for each tag. A tag in another alphabet, such as _Νέα_, gets a file name made from it, such as `tag-1k3f9a.html`, as file names are in Latin letters.
- **`blog/feed.xml`** is your blog's feed (RSS), for readers who follow blogs in an app. Every page links to it. A feed needs your site's web address ([Site Settings › Web address](site-settings.md#web-address)), as its links are whole addresses; until you add it, there's no feed and Site Check says so.

Site Check also tips you when a post has no summary or no picture, which Latest posts and shares show.
