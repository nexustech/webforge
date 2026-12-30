import {
  Button,
  ConfirmDialog,
  cn,
  EmptyState,
  FileName,
  Input,
  ScrollArea,
  ToggleGroup,
  ToggleGroupItem,
  WithTooltip,
} from "@webforge/editor-ui";
import {
  type DisabledReasonText,
  formatFileSize,
  formatList,
  plural,
  reason,
  t,
} from "@webforge/i18n";
import type { FileMeta, ImageMeta, MediaId, MediaMeta } from "@webforge/model";
import { ImageIcon, ImagePlusIcon } from "lucide-react";
import { type DragEvent, type KeyboardEvent, type PointerEvent, useId, useState } from "react";
import { type MediaApi, mediaImageUrl } from "../../shared/ipc/media.js";
import { callMain } from "../call-main.js";
import type { AskFirst } from "../editor/ask-first.js";
import type { EditorSession } from "../editor/editor-session.js";
import { useDocument } from "../editor/use-document.js";
import { useRunning } from "../use-running.js";
import { addedSomeNotice, addWithProgress, chooseAndImport } from "./choose-media.js";
import { documentFacts, documentIcon } from "./document-types.js";
import { importDrop, importOutcome, NOTHING_ADDED, type Notify } from "./import-media.js";
import {
  addMedia,
  CROP_PRESETS,
  cropMedia,
  cropPresetOf,
  deleteMedia,
  replaceMedia,
  setFocalPoint,
} from "./media-commands.js";
import { mediaUsage, unplacedSharedUsage } from "./media-usage.js";
import { useGesture } from "./use-gesture.js";

/** Props of {@link MediaPanel}. */
export type MediaPanelProps = {
  readonly session: EditorSession;
  /**
   * The person's *Ask before changes…* (#2543): off, deleting an image the site uses is made at
   * once, with a notice that offers Undo. The window's (`AskingFirst`), `askFirstForTest()` in tests.
   */
  readonly askFirst: AskFirst;
  /** The preload API's Media calls (`ctx.api.media`), or a stand-in in tests and stories. */
  readonly media: Pick<
    MediaApi,
    "import" | "importFiles" | "choose" | "cancelImport" | "onImportProgress"
  >;
  /** Shows a message, e.g. why a file wasn't added (`importNotices`). */
  readonly notify: Notify;
  /** Where an image shows; the `webforge-media:` scheme by default, data URLs in stories. */
  readonly imageUrl?: (item: ImageMeta, size: "thumbnail" | "original") => string;
};

/** How far one arrow-key press moves the focal point. */
const FOCAL_STEP = 0.05;

const ARROWS: Readonly<Record<string, { readonly x: number; readonly y: number }>> = {
  ArrowLeft: { x: -FOCAL_STEP, y: 0 },
  ArrowRight: { x: FOCAL_STEP, y: 0 },
  ArrowUp: { x: 0, y: -FOCAL_STEP },
  ArrowDown: { x: 0, y: FOCAL_STEP },
};

/**
 * Each question's line and its reach once done, by what's deleted (an image, or a file pages link
 * to) and where it's used: plurals' bases, so the strings check sees each one read.
 */
const USAGE_KEYS = {
  image: {
    asked: "site.media.deleteDialog.usedOn",
    done: "site.media.deleteDialog.usedOn.done",
    sharedAsked: "site.media.deleteDialog.usedInShared",
    sharedDone: "site.media.deleteDialog.usedInShared.done",
  },
  file: {
    asked: "site.media.deleteDialog.linkedFrom",
    done: "site.media.deleteDialog.linkedFrom.done",
    sharedAsked: "site.media.deleteDialog.linkedFromShared",
    sharedDone: "site.media.deleteDialog.linkedFromShared.done",
  },
} as const;

/**
 * Why deleting `item` warns: the question's line, and its notice's line once deleted without asking
 * (#2543), from the same numbers. By the `pages` that use it, or else the shared sections no page
 * shows yet that do (F-ED-23).
 */
function usageLines(
  item: MediaMeta,
  pages: number,
  shared: readonly string[],
): { readonly asked: string; readonly done: string } {
  const keys = USAGE_KEYS[item.kind === "file" ? "file" : "image"];
  if (pages > 0) {
    return { asked: plural(keys.asked, pages), done: plural(keys.done, pages) };
  }
  const names = formatList(shared.map((each) => t("history.namedItem", { name: each })));
  return {
    asked: plural(keys.sharedAsked, shared.length, { names }),
    done: plural(keys.sharedDone, shared.length, { names }),
  };
}

/**
 * The Site panel's Media (F-ED-5, G14, G15): the site's images and files, added from a dialog or by
 * dropping them on the panel. Choosing one shows its details: alt text (reused wherever the image
 * is placed), the focal point, a crop with aspect presets, Replace and Delete. Every change is one
 * undo step.
 */
export function MediaPanel({
  session,
  askFirst,
  media,
  notify,
  imageUrl = mediaImageUrl,
}: MediaPanelProps) {
  const items = useDocument(session, (site) => site.media);
  const [selectedId, setSelectedId] = useState<MediaId>();
  const [dragging, setDragging] = useState(false);
  /** An image to delete that pages still use, and how many: the user confirms first. */
  // The item to delete once confirmed, with the pages using it, or else the shared sections no
  // page shows yet that use it (F-ED-23).
  const [confirming, setConfirming] = useState<{
    item: MediaMeta;
    pages: number;
    shared: readonly string[];
  }>();
  const list = Object.values(items);
  // Undo or another change can take the chosen item away.
  const selected = selectedId === undefined ? undefined : items[selectedId];

  // Add… and Replace… while the files chosen with either are added (#2748): off, saying why.
  const [adding, whileAdding] = useRunning();
  const busy = adding ? reason("site.media.adding.busy") : false;

  /** Adds the files chosen in Media's dialog, choosing the first: stopped, what came in stays. */
  const addChosen = async () => {
    const chosen = await chooseAndImport(media, notify, { files: "several", kind: "any" });
    addMedia(session, chosen.items, addedSomeNotice(chosen));
    const [first] = chosen.items;
    if (first !== undefined) setSelectedId(first.id);
  };

  /**
   * Imports a drop (#1745): after the editor's one delay a notice counts the files that came in,
   * with Cancel, which stops a picture being converted (#2861) and the files after it. What came in stays, as one step, and the
   * notice says how many with Undo, as it does when a later request fails. Only Cancel stops it: Esc
   * and closing the notice don't, and closing the window lets main finish the request it's on, then
   * closes the site as at any other time.
   */
  const dropFiles = async (files: readonly File[]) => {
    const stop = new AbortController();
    const operationId = crypto.randomUUID();
    const result = await addWithProgress({
      cancel: () => {
        stop.abort();
        // The files after the one being added stop all the same, so a call that fails is only
        // logged: "it's still going" wouldn't be so.
        return callMain(() => media.cancelImport(operationId), { context: "media.import.cancel" });
      },
      run: (onProgress) =>
        importOutcome(
          () => importDrop(files, media, { onProgress, signal: stop.signal, operationId }),
          notify,
        ),
      failed: NOTHING_ADDED,
    });
    const added = result.items;
    // The progress notice has gone. Stopped, or a later request failed, the step's Undo notice says
    // how many came in: a notice of its own, drawn as every Undo notice is, not the progress
    // notice's quiet Cancel restyled.
    const stopped = stop.signal.aborted || !result.complete;
    addMedia(session, added, addedSomeNotice({ items: added, stopped, total: files.length }));
    const [first] = added;
    if (first !== undefined) setSelectedId(first.id);
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const files = [...event.dataTransfer.files];
    if (files.length > 0) {
      void dropFiles(files);
    }
  };

  return (
    <section
      aria-label={t("site.media.title")}
      className={cn(
        "flex h-full min-h-0 flex-col",
        dragging && "outline-2 -outline-offset-2 outline-ring",
      )}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(event) => {
        const into = event.relatedTarget;
        if (!(into instanceof Node && event.currentTarget.contains(into))) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <div className="flex flex-col gap-1 p-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="w-full"
          unavailable={busy}
          onClick={() => whileAdding(addChosen)}
        >
          <ImagePlusIcon />
          {t("site.media.add")}
        </Button>
        <p className="m-0 text-xs text-muted-foreground">{t("site.media.dropHint")}</p>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {list.length === 0 ? (
          <EmptyState icon={ImageIcon}>{t("site.media.empty")}</EmptyState>
        ) : (
          <ul
            aria-label={t("site.media.list")}
            className="m-0 grid list-none grid-cols-2 gap-1.5 p-2 pt-0"
          >
            {list.map((item) => (
              <li key={item.id}>
                {/* Its whole name when the tile cuts it (#1452). */}
                <WithTooltip tooltip={item.fileName} whenCut>
                  <button
                    type="button"
                    aria-pressed={item.id === selectedId}
                    className={cn(
                      "flex w-full flex-col overflow-hidden rounded-sm border border-border bg-input text-left",
                      "outline-none hover:border-border-strong focus-visible:focus-ring",
                      item.id === selectedId && "border-ring",
                    )}
                    onClick={() => setSelectedId(item.id)}
                  >
                    {item.kind === "image" ? (
                      <img
                        src={imageUrl(item, "thumbnail")}
                        alt=""
                        className="aspect-[4/3] w-full object-cover"
                        style={focalStyle(item)}
                      />
                    ) : (
                      <DocumentTile file={item} />
                    )}
                    {/* Cut in the middle to keep its extension in view (#1452). */}
                    <FileName name={item.fileName} className="px-1.5 py-1 text-xs" />
                  </button>
                </WithTooltip>
              </li>
            ))}
          </ul>
        )}
        {selected === undefined ? null : (
          <MediaDetails
            key={selected.id}
            item={selected}
            session={session}
            imageUrl={imageUrl}
            replacing={busy}
            onReplace={() =>
              whileAdding(async () => {
                // The chosen file takes the item's place; it isn't added as an item of its own.
                // Stopped, nothing takes it. Of the item's own kind (#2752): the pages show an
                // image, or link to a document.
                const chosen = await chooseAndImport(media, notify, {
                  files: "one",
                  kind: selected.kind,
                });
                const [replacement] = chosen.items;
                if (replacement !== undefined && !chosen.stopped) {
                  replaceMedia(session, selected.id, replacement);
                }
              })
            }
            onDelete={() => {
              const site = session.history.document.getState();
              const pages = mediaUsage(site, session.library).get(selected.id) ?? 0;
              const shared = unplacedSharedUsage(site, session.library).get(selected.id) ?? [];
              if (pages === 0 && shared.length === 0) {
                deleteMedia(session, selected.id);
                setSelectedId(undefined);
              } else if (!askFirst.asks()) {
                // Not asked, as the person chose: its notice says what used it, with Undo.
                askFirst.skip(usageLines(selected, pages, shared).done);
                deleteMedia(session, selected.id);
                setSelectedId(undefined);
              } else {
                setConfirming({ item: selected, pages, shared });
              }
            }}
          />
        )}
      </ScrollArea>
      <ConfirmDialog
        open={confirming !== undefined}
        title={t("site.media.deleteDialog.title", { name: confirming?.item.fileName ?? "" })}
        description={
          confirming === undefined
            ? ""
            : usageLines(confirming.item, confirming.pages, confirming.shared).asked
        }
        confirm={t("site.media.deleteDialog.confirm")}
        cancel={t("site.media.deleteDialog.cancel")}
        // Undo brings it back: the ordinary button, not red (#1445).
        onConfirm={() => {
          if (confirming !== undefined) {
            // Placements keep pointing at the image, so Undo brings every one of them back.
            deleteMedia(session, confirming.item.id);
            setSelectedId(undefined);
          }
          setConfirming(undefined);
        }}
        onCancel={() => setConfirming(undefined)}
        dontAskAgain={askFirst.dontAskAgain}
      />
    </section>
  );
}

/** Keeps the focal point in view where a thumbnail is cut to fit (G14). */
function focalStyle(item: ImageMeta) {
  const focal = item.focal ?? { x: 0.5, y: 0.5 };
  return { objectPosition: `${focal.x * 100}% ${focal.y * 100}%` };
}

type DetailsProps = {
  readonly item: MediaMeta;
  readonly session: EditorSession;
  readonly imageUrl: NonNullable<MediaPanelProps["imageUrl"]>;
  /** Why *Replace…* is off while chosen files are added (#2748), or `false`. */
  readonly replacing: false | DisabledReasonText;
  readonly onReplace: () => void;
  readonly onDelete: () => void;
};

/** The chosen item's details and actions. */
function MediaDetails({ item, session, imageUrl, replacing, onReplace, onDelete }: DetailsProps) {
  return (
    <section
      aria-label={t("site.media.details", { name: item.fileName })}
      className="flex flex-col gap-3 border-t border-border p-2"
    >
      {item.kind === "image" ? (
        <ImageDetails image={item} session={session} imageUrl={imageUrl} />
      ) : (
        <p className="m-0 text-xs text-muted-foreground">{documentFacts(item)}</p>
      )}
      <div className="flex gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          unavailable={replacing}
          onClick={onReplace}
        >
          {t("site.media.replace")}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDelete}>
          {t("site.media.delete")}
        </Button>
      </div>
    </section>
  );
}

/** A document's place in the grid: its type's icon and size; never a preview (1.28). */
function DocumentTile({ file }: { readonly file: FileMeta }) {
  const Icon = documentIcon(file.mimeType);
  return (
    <span className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1">
      <Icon aria-hidden className="size-6 text-muted-foreground" />
      {file.size === undefined ? null : (
        <span className="text-2xs text-muted-foreground">{formatFileSize(file.size)}</span>
      )}
    </span>
  );
}

type ImageDetailsProps = {
  readonly image: ImageMeta;
  readonly session: EditorSession;
  readonly imageUrl: NonNullable<MediaPanelProps["imageUrl"]>;
};

/** An image's focal point, size, alt text and crop. */
function ImageDetails({ image, session, imageUrl }: ImageDetailsProps) {
  const ids = { alt: useId(), altHint: useId(), focalHint: useId(), crop: useId() };
  const alt = useGesture(session, "props", t("site.media.history.alt", { name: image.fileName }));
  const focal = image.focal ?? { x: 0.5, y: 0.5 };
  const focalText = t("site.media.focalValue", {
    x: Math.round(focal.x * 100),
    y: Math.round(focal.y * 100),
  });

  const pointAt = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setFocalPoint(session, image.id, {
      x: (event.clientX - box.left) / box.width,
      y: (event.clientY - box.top) / box.height,
    });
  };
  const moveWithKeys = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = ARROWS[event.key];
    if (step !== undefined) {
      event.preventDefault();
      setFocalPoint(session, image.id, { x: focal.x + step.x, y: focal.y + step.y }, true);
    }
  };

  return (
    <>
      <div className="flex flex-col gap-1">
        {/* Pointer users click where the focal point goes; the marker takes the arrow keys. */}
        <div className="relative overflow-hidden rounded-sm bg-input" onPointerDown={pointAt}>
          <img
            src={imageUrl(image, "thumbnail")}
            alt=""
            className="block w-full"
            draggable={false}
          />
          {image.crop === undefined ? null : (
            <span
              aria-hidden
              className="pointer-events-none absolute border border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]"
              style={{
                left: `${image.crop.x * 100}%`,
                top: `${image.crop.y * 100}%`,
                width: `${image.crop.width * 100}%`,
                height: `${image.crop.height * 100}%`,
              }}
            />
          )}
          <WithTooltip tooltip={focalText}>
            <button
              type="button"
              aria-label={t("site.media.focalAt", { value: focalText })}
              aria-describedby={ids.focalHint}
              className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-accent shadow outline-none focus-visible:focus-ring"
              style={{ left: `${focal.x * 100}%`, top: `${focal.y * 100}%` }}
              onKeyDown={moveWithKeys}
              // The click on the image below moves the point; the marker itself stays put.
              onPointerDown={(event) => event.stopPropagation()}
            />
          </WithTooltip>
        </div>
        <p id={ids.focalHint} className="m-0 text-xs text-muted-foreground">
          {t("site.media.focalHint")}
        </p>
        <p className="m-0 text-xs text-muted-foreground">
          {t("site.media.fileSize", { width: image.width, height: image.height })}
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.alt} className="text-xs font-medium">
          {t("site.media.alt")}
        </label>
        <Input
          id={ids.alt}
          type="text"
          aria-describedby={ids.altHint}
          value={image.alt}
          onChange={(event) => {
            const value = event.target.value;
            alt.update((draft) => {
              const current = draft.media[image.id];
              if (current?.kind === "image") current.alt = value;
            });
          }}
          onBlur={() => alt.commit()}
        />
        <p id={ids.altHint} className="m-0 text-xs text-muted-foreground">
          {t("site.media.altHint")}
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <span id={ids.crop} className="text-xs font-medium">
          {t("site.media.crop")}
        </span>
        <ToggleGroup
          type="single"
          aria-labelledby={ids.crop}
          className="flex-wrap"
          value={cropPresetOf(image) ?? ""}
          onValueChange={(value) => {
            const preset = CROP_PRESETS.find((candidate) => candidate.key === value);
            if (preset !== undefined) cropMedia(session, image.id, preset.key);
          }}
        >
          {CROP_PRESETS.map((preset) => (
            <ToggleGroupItem key={preset.key} value={preset.key}>
              {t(`site.media.crop.${preset.key}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
    </>
  );
}
