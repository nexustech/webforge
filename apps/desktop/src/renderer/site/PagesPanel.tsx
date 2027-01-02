import {
  Button,
  ConfirmDialog,
  cn,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  LabelWithReason,
  type MenuDialogHandlers,
  moveReasons,
  RowActions,
  type RowMenu,
  ScrollArea,
  useEditorLevel,
  useMenuDialog,
  useRowMenus,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import {
  COLLECTION_NAME_MAX,
  type Collection,
  type CollectionId,
  collectionItems,
  collectionOf,
  isDraftPage,
  PAGE_FOLDER_MAX,
  PAGE_TITLE_MAX,
  type PageEntry,
  type PageId,
  pageFile,
  type SiteDoc,
} from "@webforge/model";
import { recipesFor, TEMPLATE_CATEGORIES } from "@webforge/templates";
import {
  FileIcon,
  FileQuestionIcon,
  FolderIcon,
  HouseIcon,
  ListXIcon,
  NewspaperIcon,
  PlusIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { type AskFirst, useAsksFirst } from "../editor/ask-first.js";
import { NameDialog } from "../shell/NameDialog.js";
import { blogFolderFor, canDeleteBlog, renameMovesBlog } from "./blog-actions.js";
import { offersCookiePolicy } from "./cookie-page.js";
import { PageSettingsDialog } from "./PageSettingsDialog.js";
import {
  canBeDraft,
  canBeHome,
  canChangeNavigation,
  canDelete,
  canDuplicate,
  canMoveToFolder,
  fileNameFor,
  fileNameInFolder,
  foldersOf,
  neighbour,
  type PageSettingsChange,
  renamedFileName,
  renameMovesPage,
} from "./page-actions.js";
import type { TellPageRemoved } from "./page-removed-notice.js";
import type { PolicyPageKind } from "./policy-sections.js";
import { recipeName } from "./recipe-name.js";

/** What the Pages panel can do; {@link SitePanel} binds them to the editor session. */
export type PagesPanelActions = {
  show(pageId: PageId): void;
  add(name: string): void;
  /** Adds a page made from page recipe `recipeId` (QS-3, 3.11a). */
  addSuggested(recipeId: string): void;
  /** Adds the privacy page, the terms or the cookie policy, from Site Settings (#855, #866). */
  addPolicy(kind: PolicyPageKind): void;
  /** Adds a Blog and its first post (6.10a). */
  addBlog(): void;
  /** Adds a post to the Blog `collectionId` (6.10a). */
  addPost(collectionId: CollectionId): void;
  /** Imports posts from Markdown or CSV files into the Blog `collectionId` (6.10b). */
  importPosts(collectionId: CollectionId): void;
  /** Renames the Blog `collectionId`, moving its posts to the new name's folder if `moveFolder`. */
  renameBlog(collectionId: CollectionId, name: string, moveFolder: boolean): void;
  /** Deletes the Blog `collectionId`, which has no posts (#937). */
  removeBlog(collectionId: CollectionId): void;
  /** Renames a page, keeping its old address working if `keepOldAddress` (#862). */
  rename(pageId: PageId, name: string, keepOldAddress: boolean): void;
  duplicate(pageId: PageId): void;
  move(pageId: PageId, direction: -1 | 1): void;
  moveToFolder(pageId: PageId, folder: string | undefined): void;
  setHome(pageId: PageId): void;
  setHidden(pageId: PageId, hidden: boolean): void;
  /** Makes a page a draft, or takes it out of drafts (G37, #864). */
  setDraft(pageId: PageId, draft: boolean): void;
  remove(pageId: PageId): void;
  changeSettings(pageId: PageId, change: PageSettingsChange): void;
  /** Says Page Settings closed as its page went (#3126). */
  readonly tellPageRemoved: TellPageRemoved;
};

/** Props of {@link PagesPanel}. */
export type PagesPanelProps = {
  readonly site: SiteDoc;
  /** The page the canvas shows. */
  readonly shownPageId: PageId;
  /** Whether the site has been published: renaming a page then keeps its old address by default. */
  readonly published?: boolean;
  readonly actions: PagesPanelActions;
  /**
   * The person's *Ask before changes…* (#2543): off, Delete Blog is made at once, with a notice
   * that offers Undo. The window's (`AskingFirst`), `askFirstForTest()` in tests and stories.
   */
  readonly askFirst: AskFirst;
  /**
   * Beside the heading, before Add Page: what the panel says for a moment, such as a change
   * waiting for its version (#1949), in a row of its own height so nothing below it moves.
   */
  readonly headingAside?: ReactNode;
};

/** A dialog the panel has open. */
type OpenDialog =
  | { readonly kind: "add" }
  | { readonly kind: "rename" | "folder" | "settings"; readonly pageId: PageId }
  | { readonly kind: "renameBlog" | "deleteBlog"; readonly collectionId: CollectionId };

/** A row of the list: a page at the top level, a folder with its pages, or a Blog with its posts. */
type Row =
  | { readonly kind: "page"; readonly page: PageEntry }
  | { readonly kind: "folder"; readonly folder: string; readonly pages: readonly PageEntry[] }
  | {
      readonly kind: "collection";
      readonly collection: Collection;
      readonly pages: readonly PageEntry[];
    };

/**
 * The list in Pages panel order; each folder sits where its first page is. A Blog (6.10a) is a
 * group of its own, headed by its name, listing its posts newest first; it sits where its first
 * post is, and after the pages when it has none.
 */
function rowsOf(site: SiteDoc): Row[] {
  const pages = site.pageOrder.flatMap((id) => site.pages[id] ?? []);
  const rows: Row[] = [];
  const seen = new Set<string>();
  const shown = new Set<string>();
  const collectionRow = (collection: Collection): Row => ({
    kind: "collection",
    collection,
    pages: collectionItems(site, collection.id),
  });
  for (const page of pages) {
    if (page.collection !== undefined) {
      const collection = collectionOf(site, page);
      if (collection !== undefined && !shown.has(collection.id)) {
        shown.add(collection.id);
        rows.push(collectionRow(collection));
      }
    } else if (page.folder === undefined) {
      rows.push({ kind: "page", page });
    } else if (!seen.has(page.folder)) {
      seen.add(page.folder);
      const { folder } = page;
      rows.push({
        kind: "folder",
        folder,
        pages: pages.filter((other) => other.folder === folder && other.collection === undefined),
      });
    }
  }
  for (const collection of Object.values(site.collections)) {
    if (!shown.has(collection.id)) rows.push(collectionRow(collection));
  }
  return rows;
}

/**
 * Site panel → Pages (F-ED-13): the site's pages in navigation order, folders grouping their
 * pages. Clicking a page shows it on the canvas; each page's menu renames, duplicates, moves, sets
 * the Home page, hides it from navigation or deletes it (after a confirmation, D5). The "Page not
 * found" page (F-ED-20) is listed like any page but can only be renamed and designed.
 */
export function PagesPanel({
  site,
  shownPageId,
  published = false,
  actions,
  askFirst,
  headingAside,
}: PagesPanelProps) {
  // A page's file is named in Advanced mode only: Simple mode shows no file names (UI rules §8.3,
  // #1738), and a page's file follows its name.
  const advanced = useEditorLevel() === "advanced";
  /** A name dialog's line under its field: the file `path` gives a name, in Advanced mode. */
  const fileLine = (path: (name: string) => string) =>
    advanced ? (name: string) => t("pages.fileName", { path: path(name) }) : undefined;
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  // Closing keeps `dialog`, so a dialog keeps its text while it fades out.
  const [open, setOpen] = useState(false);
  const openDialog = (next: OpenDialog) => {
    setDialog(next);
    setOpen(true);
  };
  // The page menu's dialogs open once the menu has closed, so their field keeps the focus.
  // Delete asks through the shared site-wide confirmation (D7), which `actions.remove` opens.
  // Whether Delete Page and Delete Blog ask first (#2543): their "…" says so (T8).
  const asks = useAsksFirst(askFirst);
  const menuDialog = useMenuDialog((next: OpenDialog | { kind: "delete"; pageId: PageId }) => {
    if (next.kind === "delete") actions.remove(next.pageId);
    else if (next.kind === "deleteBlog" && !askFirst.asks()) {
      // Not asked, as the person chose: its notice offers Undo. Once the menu has closed, as
      // Delete Page's change is made.
      askFirst.skip(t("blog.deleteDialog.description.done"));
      actions.removeBlog(next.collectionId);
    } else openDialog(next);
  });
  // A right-click on a page or blog opens its "…" menu's items at the pointer (#1446).
  const rowMenus = useRowMenus();
  const close = () => setOpen(false);
  const dialogPage = dialog !== null && "pageId" in dialog ? site.pages[dialog.pageId] : undefined;
  const dialogBlog =
    dialog !== null && "collectionId" in dialog ? site.collections[dialog.collectionId] : undefined;

  const pageRow = (page: PageEntry, indented: boolean) => {
    const home = page.id === site.homePageId;
    const notFound = page.kind === "not-found";
    const isDraft = isDraftPage(site, page);
    const Icon = home ? HouseIcon : notFound ? FileQuestionIcon : FileIcon;
    const shown = page.id === shownPageId;
    return (
      <li
        key={page.id}
        className="group relative"
        onContextMenu={rowMenus.of(page.id).onContextMenu}
      >
        <button
          type="button"
          className={cn(
            // A long name wraps, its icon and marks on its first line (#1731): 28 px for one line.
            "flex min-h-7 w-full items-start gap-1.5 rounded-sm px-2 py-1.5 pr-8 text-left text-xs leading-4 outline-none",
            "hover:bg-hover focus-visible:focus-ring-inset",
            indented && "pl-6",
            shown && "bg-accent font-medium text-accent-foreground",
          )}
          aria-current={shown ? "page" : undefined}
          onClick={() => actions.show(page.id)}
        >
          <Icon aria-hidden className="mt-px size-3.5 shrink-0" />
          <span className="min-w-0 break-words">{page.title}</span>
          {home && <span className="sr-only">{t("ui.aside", { aside: t("pages.home") })}</span>}
          {notFound && (
            <span className="sr-only">{t("ui.aside", { aside: t("pages.notFound") })}</span>
          )}
          {isDraft && (
            // A draft (G37, #864): kept in the site, not on the website.
            <span className="ml-auto shrink-0 rounded-sm border border-border px-1 text-2xs leading-[14px] text-muted-foreground">
              {t("pages.draftBadge")}
            </span>
          )}
          {page.settings.hideFromNavigation && !notFound && (
            <>
              <ListXIcon
                aria-hidden
                className={cn(
                  "mt-px size-3.5 shrink-0 text-muted-foreground",
                  !isDraft && "ml-auto",
                )}
              />
              <span className="sr-only">
                {t("ui.aside", { aside: t("pages.hiddenFromNavigation") })}
              </span>
            </>
          )}
        </button>
        <PageMenu
          site={site}
          page={page}
          actions={actions}
          onSettings={() => menuDialog.choose({ kind: "settings", pageId: page.id })}
          onRename={() => menuDialog.choose({ kind: "rename", pageId: page.id })}
          onNewFolder={() => menuDialog.choose({ kind: "folder", pageId: page.id })}
          onDelete={() => menuDialog.choose({ kind: "delete", pageId: page.id })}
          asksFirst={asks}
          menuDialog={menuDialog}
          menu={rowMenus.of(page.id)}
        />
      </li>
    );
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-7 shrink-0 items-center justify-between pr-1 pl-2">
        <h2 className="text-xs font-medium text-muted-foreground">{t("pages.title")}</h2>
        {headingAside}
        <DropdownMenu modal={false} onOpenChange={menuDialog.onOpenChange}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("pages.add")}
              tooltip={t("pages.add")}
            >
              <PlusIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onCloseAutoFocus={menuDialog.onCloseAutoFocus}>
            <DropdownMenuItem onSelect={() => menuDialog.choose({ kind: "add" })}>
              {t("pages.addBlank")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => actions.addPolicy("privacy")}>
              {t("pages.addPrivacy")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => actions.addPolicy("terms")}>
              {t("pages.addTerms")}
            </DropdownMenuItem>
            {/* One Blog per site: its group has New Post (6.10a). */}
            {!Object.values(site.collections).some((each) => each.preset === "blog") && (
              <DropdownMenuItem onSelect={actions.addBlog}>{t("blog.add")}</DropdownMenuItem>
            )}
            {/* Only while Google Analytics is on: nothing else on the site sets cookies unasked. */}
            {offersCookiePolicy(site) && (
              <DropdownMenuItem onSelect={() => actions.addPolicy("cookies")}>
                {t("pages.addCookies")}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>{t("pages.addSuggested")}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {/* By business type: the site doesn't keep the template it started from. */}
                {TEMPLATE_CATEGORIES.map((category) => (
                  <DropdownMenuSub key={category}>
                    <DropdownMenuSubTrigger>
                      {t(`template.category.${category}`)}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {recipesFor(category).map((recipe) => (
                        <DropdownMenuItem
                          key={recipe.id}
                          onSelect={() => actions.addSuggested(recipe.id)}
                        >
                          {recipeName(recipe.id, recipe.title)}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <ul aria-label={t("pages.title")} className="p-1">
          {rowsOf(site).map((row) =>
            row.kind === "page" ? (
              pageRow(row.page, false)
            ) : row.kind === "collection" ? (
              <li
                key={`collection:${row.collection.id}`}
                // Its posts' rows open their own menus (`useRowMenus` keeps them from reaching it).
                onContextMenu={rowMenus.of(`collection:${row.collection.id}`).onContextMenu}
              >
                {/* A long name wraps, its icon and buttons by its first line, as a page's (#1731). */}
                <div className="group flex min-h-7 items-start gap-1.5 pr-1 pl-2 text-xs text-muted-foreground">
                  <NewspaperIcon aria-hidden className="mt-2 size-3.5 shrink-0" />
                  <span className="min-w-0 break-words py-1.5 leading-4">
                    {row.collection.name}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="ml-auto size-7"
                    aria-label={t("ui.withAside", {
                      label: t("blog.newPost"),
                      aside: row.collection.name,
                    })}
                    tooltip={t("blog.newPost")}
                    onClick={() => actions.addPost(row.collection.id)}
                  >
                    <PlusIcon />
                  </Button>
                  <RowActions
                    label={t("pages.actions", { name: row.collection.name })}
                    menu={rowMenus.of(`collection:${row.collection.id}`)}
                    menuDialog={menuDialog}
                    className=""
                    items={() => (
                      <>
                        <DropdownMenuItem onSelect={() => actions.addPost(row.collection.id)}>
                          {t("blog.newPost")}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => actions.importPosts(row.collection.id)}>
                          {t("blog.import")}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() =>
                            menuDialog.choose({
                              kind: "renameBlog",
                              collectionId: row.collection.id,
                            })
                          }
                        >
                          {t("blog.rename")}
                        </DropdownMenuItem>
                        {canDeleteBlog(site, row.collection.id) && (
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() =>
                              menuDialog.choose({
                                kind: "deleteBlog",
                                collectionId: row.collection.id,
                              })
                            }
                          >
                            {t(asks ? "blog.delete" : "blog.deleteAtOnce")}
                          </DropdownMenuItem>
                        )}
                      </>
                    )}
                  />
                </div>
                <ul aria-label={row.collection.name}>
                  {row.pages.length === 0 ? (
                    // empty state: a row in the Pages tree, not a panel; its words give the next step
                    <li className="h-7 pl-6 text-xs leading-7 text-muted-foreground">
                      {t("blog.noPosts")}
                    </li>
                  ) : (
                    row.pages.map((page) => pageRow(page, true))
                  )}
                </ul>
              </li>
            ) : (
              <li key={`folder:${row.folder}`}>
                <div className="flex min-h-7 items-start gap-1.5 px-2 py-1.5 text-xs leading-4 text-muted-foreground">
                  <FolderIcon aria-hidden className="mt-px size-3.5 shrink-0" />
                  <span className="min-w-0 break-words">{row.folder}</span>
                </div>
                <ul aria-label={row.folder}>{row.pages.map((page) => pageRow(page, true))}</ul>
              </li>
            ),
          )}
        </ul>
      </ScrollArea>

      <NameDialog
        open={open && dialog?.kind === "add"}
        title={t("pages.addDialog.title")}
        label={t("pages.nameLabel")}
        maxLength={PAGE_TITLE_MAX}
        initialValue={t("pages.newPageName")}
        confirm={t("pages.addDialog.confirm")}
        describe={fileLine((name) => fileNameFor(site, name, undefined))}
        onSubmit={(name) => {
          actions.add(name);
          close();
        }}
        onCancel={close}
      />
      <NameDialog
        open={open && dialog?.kind === "rename" && dialogPage !== undefined}
        title={t("pages.renameDialog.title")}
        label={t("pages.nameLabel")}
        maxLength={PAGE_TITLE_MAX}
        initialValue={dialogPage?.title ?? ""}
        confirm={t("pages.renameDialog.confirm")}
        describe={fileLine((name) =>
          dialogPage === undefined ? "" : renamedFileName(site, dialogPage.id, name),
        )}
        option={{
          label: t("pages.keepOldAddress"),
          help: () =>
            advanced
              ? t("pages.keepOldAddressHint", {
                  path: dialogPage === undefined ? "" : (pageFile(site, dialogPage.id) ?? ""),
                })
              : t("pages.keepOldAddressHintSimple"),
          initial: published,
          shown: (name) => dialogPage !== undefined && renameMovesPage(site, dialogPage.id, name),
        }}
        onSubmit={(name, keepOldAddress) => {
          if (dialogPage !== undefined) {
            actions.rename(dialogPage.id, name, keepOldAddress);
          }
          close();
        }}
        onCancel={close}
      />
      <NameDialog
        open={open && dialog?.kind === "folder" && dialogPage !== undefined}
        title={t("pages.folderDialog.title")}
        description={t("pages.folderDialog.description", { name: dialogPage?.title ?? "" })}
        label={t("pages.folderLabel")}
        maxLength={PAGE_FOLDER_MAX}
        initialValue=""
        confirm={t("pages.folderDialog.confirm")}
        describe={fileLine((name) =>
          dialogPage === undefined ? "" : fileNameInFolder(site, dialogPage.id, name),
        )}
        onSubmit={(name) => {
          if (dialogPage !== undefined) {
            actions.moveToFolder(dialogPage.id, name);
          }
          close();
        }}
        onCancel={close}
      />
      <NameDialog
        open={open && dialog?.kind === "renameBlog" && dialogBlog !== undefined}
        title={t("blog.renameDialog.title")}
        label={t("blog.renameDialog.label")}
        maxLength={COLLECTION_NAME_MAX}
        initialValue={dialogBlog?.name ?? ""}
        confirm={t("blog.renameDialog.confirm")}
        option={{
          label: t("blog.renameDialog.moveFolder"),
          help: (name) =>
            dialogBlog === undefined
              ? ""
              : t(published ? "blog.renameDialog.moveHintKept" : "blog.renameDialog.moveHint", {
                  from: dialogBlog.folder,
                  folder: blogFolderFor(site, dialogBlog.id, name),
                }),
          // Once the site has been published, its posts' addresses are out there: kept unless asked.
          initial: !published,
          shown: (name) => dialogBlog !== undefined && renameMovesBlog(site, dialogBlog.id, name),
        }}
        onSubmit={(name, moveFolder) => {
          if (dialogBlog !== undefined) {
            actions.renameBlog(dialogBlog.id, name, moveFolder);
          }
          close();
        }}
        onCancel={close}
      />
      <ConfirmDialog
        open={open && dialog?.kind === "deleteBlog" && dialogBlog !== undefined}
        title={t("blog.deleteDialog.title", { name: dialogBlog?.name ?? "" })}
        description={t("blog.deleteDialog.description")}
        confirm={t("blog.deleteDialog.confirm")}
        cancel={t("blog.deleteDialog.cancel")}
        // Undo brings it back: the ordinary button, not red (#1445).
        onConfirm={() => {
          if (dialogBlog !== undefined) actions.removeBlog(dialogBlog.id);
          close();
        }}
        onCancel={close}
        dontAskAgain={askFirst.dontAskAgain}
      />
      <PageSettingsDialog
        open={open && dialog?.kind === "settings"}
        site={site}
        page={dialogPage}
        onPageGone={actions.tellPageRemoved}
        onSave={(change) => {
          if (dialogPage !== undefined) {
            actions.changeSettings(dialogPage.id, change);
          }
          close();
        }}
        onCancel={close}
      />
    </div>
  );
}

/** Props of {@link PageMenu}. */
type PageMenuProps = {
  readonly site: SiteDoc;
  readonly page: PageEntry;
  readonly actions: PagesPanelActions;
  readonly onSettings: () => void;
  readonly onRename: () => void;
  readonly onNewFolder: () => void;
  readonly onDelete: () => void;
  /** Whether Delete asks first (#2543), which its "…" says (T8). */
  readonly asksFirst: boolean;
  /** Opens the dialog chosen once the menu has closed, and where the focus goes then. */
  readonly menuDialog: MenuDialogHandlers;
};

/**
 * The "…" menu of one page: its button always shown, quietly, and its items on a right-click on the
 * row too (#1446).
 */
function PageMenu(props: PageMenuProps & { readonly menu: RowMenu }) {
  const { page, menu, menuDialog } = props;
  return (
    <RowActions
      label={t("pages.actions", { name: page.title })}
      menu={menu}
      menuDialog={menuDialog}
      items={() => <PageMenuItems {...props} />}
    />
  );
}

/** The items of {@link PageMenu}, worked out only while it is open. */
function PageMenuItems({
  site,
  page,
  actions,
  onSettings,
  onRename,
  onNewFolder,
  onDelete,
  asksFirst,
}: PageMenuProps) {
  const folders = foldersOf(site).filter((folder) => folder !== page.folder);
  // Why Move Up or Down is off, at an end of the list (#2251).
  const { up: upOff, down: downOff } = moveReasons(
    neighbour(site, page.id, -1) === undefined,
    neighbour(site, page.id, 1) === undefined,
  );
  return (
    <>
      <DropdownMenuItem onSelect={onSettings}>{t("pageSettings.open")}</DropdownMenuItem>
      <DropdownMenuItem onSelect={onRename}>{t("pages.rename")}</DropdownMenuItem>
      {canDuplicate(page) && (
        <DropdownMenuItem onSelect={() => actions.duplicate(page.id)}>
          {t("pages.duplicate")}
        </DropdownMenuItem>
      )}
      {/* A Blog lists its posts by date, so they aren't moved up or down (6.10a). */}
      {page.collection === undefined && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem unavailable={upOff} onSelect={() => actions.move(page.id, -1)}>
            <LabelWithReason name={t("pages.moveUp")} reason={upOff} />
          </DropdownMenuItem>
          <DropdownMenuItem unavailable={downOff} onSelect={() => actions.move(page.id, 1)}>
            <LabelWithReason name={t("pages.moveDown")} reason={downOff} />
          </DropdownMenuItem>
        </>
      )}
      {canMoveToFolder(site, page) && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>{t("pages.moveToFolder")}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {page.folder !== undefined && (
              <DropdownMenuItem onSelect={() => actions.moveToFolder(page.id, undefined)}>
                {t("pages.noFolder")}
              </DropdownMenuItem>
            )}
            {folders.map((folder) => (
              <DropdownMenuItem key={folder} onSelect={() => actions.moveToFolder(page.id, folder)}>
                {folder}
              </DropdownMenuItem>
            ))}
            {(page.folder !== undefined || folders.length > 0) && <DropdownMenuSeparator />}
            <DropdownMenuItem onSelect={onNewFolder}>{t("pages.newFolder")}</DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      {(canBeHome(site, page) || canChangeNavigation(page)) && <DropdownMenuSeparator />}
      {canBeHome(site, page) && (
        <DropdownMenuItem onSelect={() => actions.setHome(page.id)}>
          {t("pages.setHome")}
        </DropdownMenuItem>
      )}
      {canChangeNavigation(page) && (
        <DropdownMenuCheckboxItem
          checked={page.settings.hideFromNavigation}
          onCheckedChange={(checked) => actions.setHidden(page.id, checked)}
        >
          {t("pages.hideFromNavigation")}
        </DropdownMenuCheckboxItem>
      )}
      {canBeDraft(site, page) && (
        <DropdownMenuCheckboxItem
          checked={page.settings.draft === true}
          onCheckedChange={(checked) => actions.setDraft(page.id, checked)}
        >
          {t("pages.draft")}
        </DropdownMenuCheckboxItem>
      )}
      {canDelete(site, page) && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={onDelete}>
            {t(asksFirst ? "pages.delete" : "pages.deleteAtOnce")}
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}
