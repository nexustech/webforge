/**
 * The Blog (`apps/desktop/src/renderer/blog/`, 6.10a, ADR 0025): a post is a page written on the
 * canvas inside the Blog's design. The UI says Blog and post, never "collection" (M2-1).
 */
export const blog = {
  // Add Page › Blog, and the Blog's group in the Pages panel.
  "blog.add": "Blog",
  "blog.name": "Blog",
  "blog.newPost": "New Post",
  "blog.newPostTitle": "New post",
  "blog.noPosts": "No posts yet: add one with New Post.",
  // The Blog's fields, beside each post's title.
  "blog.field.date": "Date",
  "blog.field.summary": "Summary",
  // words: a blog post's picture, as the glossary has it
  "blog.field.picture": "Picture",
  "blog.field.tags": "Tags",
  // What a new Blog starts with: its design, and a first post to show it.
  "blog.design.title": "Post title",
  "blog.design.date": "Date",
  "blog.design.home": "Back to Home",
  "blog.firstPost.title": "Our first post",
  "blog.firstPost.summary": "What's new, in a sentence or two.",
  // words: a blog post's picture, as the glossary has it
  "blog.firstPost.text": "<p>Write your post here. Its title, date and picture are above.</p>",
  // The banner over the canvas while an element of the design is selected.
  "blog.banner.one": "Editing the design of “{name}”: changes show on its {count} post",
  "blog.banner.other": "Editing the design of “{name}”: changes show on all {count} posts",
  // Asked before an element leaves the design, and so every post (D7).
  "blog.designDelete.title": "Delete {item} from the Design of “{name}”?",
  "blog.designCut.title": "Cut {item} from the Design of “{name}”?",
  "blog.designChange": "Every post shows the change.",
  // What an element of the design shows while the post's field is empty, on the canvas only.
  "blog.empty": "The post's {field}: add it in Page Settings",
  // The Edit panel's "shows" choice, in the design.
  "blog.binding.field": "The post's {field}",
  "blog.binding.title": "Title",
  // words: a blog post's picture, as the glossary has it
  "blog.binding.ownPicture": "Its own picture",
  // Page Settings for a post.
  // words: a blog post's picture, as the glossary has it
  "blog.settings.noPicture": "No picture",
  "blog.settings.dateHint": "Posts are listed newest first.",
  "blog.settings.summaryHint": "A sentence or two, shown where the design shows the summary.",
  "blog.settings.tagsHint":
    "Separated by commas: Opening times, News. Each tag gets a page listing its posts.",
  // Import Posts… (6.10b).
  "blog.import": "Import Posts…",
  "blog.import.chooseTitle": "Import Posts",
  "blog.import.fileType": "Markdown or CSV",
  "blog.import.done.one": "Imported 1 post",
  "blog.import.done.other": "Imported {count} posts",
  // Where the posts are, by the blog's own name (#1740).
  "blog.import.doneNext": "They're in Pages, under “{blog}”.",
  "blog.import.none": "No posts found in the files: see Help for what they need",
  "blog.import.tooLarge": "“{name}” is too large to import: split it into smaller files",
  "blog.import.tooMany": "Choose at most 200 files at once",
  // Undo steps.
  "blog.history.imported.one": "Imported {count} post",
  "blog.history.imported.other": "Imported {count} posts",
  "blog.item": "post “{name}”",
  "blog.history.addedBlog": "Added a blog",
  "blog.history.editedDesign": "Edited the design of “{name}”",
  // What a change did, done in a design (#936), one message so a language orders it (#1754).
  "blog.history.inDesign": "{change} in the design of “{name}”",
  "blog.history.changedPost": "Changed post settings",
  "blog.history.binding": "{item} shows the post's {field}",
  // Renaming a blog, its folder with it, and deleting it while it has no posts (#937).
  "blog.rename": "Rename…",
  "blog.delete": "Delete…",
  // Delete with Ask before changes… off (#2543): it acts at once, so no "…" (T8).
  "blog.deleteAtOnce": "Delete",
  "blog.renameDialog.title": "Rename Blog",
  "blog.renameDialog.label": "Name",
  "blog.renameDialog.confirm": "Rename",
  "blog.renameDialog.moveFolder": "Move its posts to a folder of the new name",
  "blog.renameDialog.moveHint": "Each post's address changes from {from}/… to {folder}/….",
  "blog.renameDialog.moveHintKept":
    "Each post's address changes from {from}/… to {folder}/…. Links and search results that use the old addresses go on to the new ones. Your blog's feed gets a new address.",
  "blog.deleteDialog.title": "Delete Blog “{name}”?",
  "blog.deleteDialog.description":
    "It has no posts. Its design and its page of posts go with it, and it leaves the menu. You can undo this.",
  // Its notice once deleted without asking (#2543): what went with it.
  "blog.deleteDialog.description.done": "Its page of posts and its menu item went with it",
  "blog.deleteDialog.cancel": "Cancel",
  "blog.deleteDialog.confirm": "Delete Blog",
  "blog.blogItem": "blog “{name}”",
  "blog.history.renamed": "Renamed blog “{name}”",
} as const;
