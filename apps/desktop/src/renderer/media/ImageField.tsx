import {
  Button,
  type FieldRenderer,
  type FieldRendererProps,
  FileName,
  Input,
  Picker,
  WithTooltip,
} from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import {
  clearsDescription,
  type ImageMeta,
  type ImageValue,
  imageValueSchema,
  isImageMeta,
} from "@webforge/model";
import { ImagePlusIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { type MediaApi, mediaImageUrl } from "../../shared/ipc/media.js";
import type { EditorSession } from "../editor/editor-session.js";
import type { ImagePickRequests } from "../editor/image-picks.js";
import { useDocument } from "../editor/use-document.js";
import { useRunning } from "../use-running.js";
import { addedSomeNotice, chooseAndImport } from "./choose-media.js";
import type { Notify } from "./import-media.js";
import { addMedia } from "./media-commands.js";

/** What the image field needs besides its field's props. */
export type ImageFieldContext = {
  readonly session: EditorSession;
  /** The preload API's Media calls; injectable for tests and stories. */
  readonly media?: Pick<MediaApi, "choose" | "cancelImport" | "onImportProgress">;
  /** Shows a message, e.g. why a file wasn't added (`importNotices`). */
  readonly notify: Notify;
  readonly imageUrl?: (item: ImageMeta, size: "thumbnail") => string;
  /** Requests to open the picker from the canvas (*Edit* on an image, F-ED-25). */
  readonly picks?: ImagePickRequests;
};

/**
 * The Edit panel's image field (F-ED-5, G15): which Media image an element shows, chosen in the
 * picker dialog (UX-15) from Media's images or added on the spot, and alt text for this placement
 * only. Left empty, the alt text is the image's own from Media, so describing an image once covers
 * every placement.
 */
export function ImageField({
  id,
  labelId,
  value,
  onChange,
  onCommit,
  session,
  media,
  notify,
  imageUrl = mediaImageUrl,
  picks,
  inItem,
}: FieldRendererProps<"image"> & ImageFieldContext) {
  const items = useDocument(session, (site) => site.media);
  const [picking, setPicking] = useState(false);
  // The element and picture whose alt text a new picture just cleared, to say so (#1371).
  const [cleared, setCleared] = useState<{
    readonly nodeId: string | null;
    readonly mediaId: string;
  }>();
  // *Edit* on the selected element's image (F-ED-25): its picker opens, focus on its button.
  useEffect(() => {
    // The canvas asks for the element's own picture, never one in a list's item (#2942).
    if (picks === undefined || inItem === true) return undefined;
    const open = () => {
      if (!picks.take(session.ui.getState().nodeId)) return;
      setPicking(true);
      document.getElementById(id)?.focus();
    };
    open();
    return picks.subscribe(open);
  }, [picks, inItem, session, id]);
  // This opening of the picker, ended as it closes or the field goes (#2583): an image added from
  // it is placed only while it's still the one open, so an answer that comes after it isn't
  // placed in a later opening, or on whatever is selected by then (anti-pattern 35).
  const opening = useRef<object>(undefined);
  useEffect(() => {
    if (!picking) return undefined;
    const now = {};
    opening.current = now;
    return () => {
      if (opening.current === now) opening.current = undefined;
    };
  }, [picking]);
  // *Add a New Image…* while the images chosen with it are added (#2748): off, saying why.
  const [adding, whileAdding] = useRunning();
  const altId = useId();
  const actionId = useId();
  const removeId = useId();
  const altHintId = useId();
  const altClearedId = useId();
  const placed = imageValueSchema.safeParse(value);
  const current = placed.success ? placed.data : undefined;
  const item = current === undefined ? undefined : items[current.mediaId];
  const image = item !== undefined && isImageMeta(item) ? item : undefined;
  // The picker's items: each image by its file name, found by its alt text too.
  const images = Object.values(items)
    .filter(isImageMeta)
    .map((each) => ({
      id: each.id,
      label: each.fileName,
      keywords: each.alt === "" ? [] : [each.alt],
      image: each,
    }));
  const api = media ?? window.webforge.media;

  /** One choice: a new value, then the end of the run, so it is one undo step. */
  const choose = (next: ImageValue | undefined) => {
    onChange(next);
    onCommit();
    setPicking(false);
  };
  // Another image gets its own alt text from Media: the old override described the old image.
  // Where that leaves it without one, the field says so and asks for one (#1371).
  const pick = (chosen: ImageMeta) => {
    const next = { mediaId: chosen.id };
    setCleared(
      clearsDescription(current, next, items)
        ? { nodeId: session.ui.getState().nodeId, mediaId: chosen.id }
        : undefined,
    );
    choose(next);
  };
  const showCleared =
    cleared !== undefined &&
    current !== undefined &&
    cleared.mediaId === current.mediaId &&
    cleared.nodeId === session.ui.getState().nodeId &&
    (current.alt ?? "") === "";
  /**
   * Adds the images chosen to Media, and places the first, unless the notice's Cancel stopped it,
   * or the picker it was added from has closed or the selection has moved since (#2583): Media
   * keeps what came in either way.
   */
  const addNew = async () => {
    const from = opening.current;
    const { pageId, nodeId } = session.ui.getState();
    const chosen = await chooseAndImport(api, notify, { files: "several", kind: "image" });
    const added = chosen.items.filter(isImageMeta);
    addMedia(session, added, addedSomeNotice({ ...chosen, items: added }));
    const [first] = added;
    const now = session.ui.getState();
    const still =
      from !== undefined &&
      opening.current === from &&
      now.pageId === pageId &&
      now.nodeId === nodeId;
    if (first !== undefined && !chosen.stopped && still) pick(first);
  };

  return (
    <div className="flex flex-col gap-1.5">
      {image === undefined ? (
        current === undefined ? null : (
          <p className="m-0 text-xs text-muted-foreground">{t("site.media.field.missing")}</p>
        )
      ) : (
        <figure className="m-0 flex flex-col gap-1">
          <img
            src={imageUrl(image, "thumbnail")}
            alt=""
            className="aspect-[4/3] w-full rounded-sm bg-input object-cover"
          />
          {/* Its file's name, cut in the middle to keep its extension in view (#1452). */}
          <WithTooltip tooltip={image.fileName} whenCut>
            <figcaption className="text-xs">
              <FileName name={image.fileName} />
            </figcaption>
          </WithTooltip>
        </figure>
      )}
      <div className="flex flex-wrap gap-1.5">
        <Button
          id={id}
          type="button"
          size="sm"
          variant="outline"
          // "Image, Choose an image…": the field's label, then what the button does.
          aria-labelledby={`${labelId} ${actionId}`}
          aria-haspopup="dialog"
          onClick={() => setPicking(true)}
        >
          <span id={actionId}>
            {current === undefined ? t("site.media.field.choose") : t("site.media.field.change")}
          </span>
        </Button>
        {current === undefined ? null : (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-labelledby={`${labelId} ${removeId}`}
            onClick={() => choose(undefined)}
          >
            <span id={removeId}>{t("site.media.field.remove")}</span>
          </Button>
        )}
      </div>
      <Picker
        open={picking}
        onOpenChange={setPicking}
        title={t("site.media.picker.title")}
        description={t("site.media.picker.description")}
        items={images}
        labelKind="fileName"
        value={current?.mediaId ?? null}
        renderItem={(candidate) => (
          <img
            src={imageUrl(candidate.image, "thumbnail")}
            alt=""
            className="aspect-square w-full rounded-sm bg-input object-cover"
          />
        )}
        renderPreview={(candidate) => (
          <>
            <img
              src={imageUrl(candidate.image, "thumbnail")}
              alt=""
              className="w-full rounded-sm bg-input object-contain"
            />
            <p className="m-0 text-xs break-all">{candidate.image.fileName}</p>
            <p className="m-0 text-xs text-muted-foreground">
              {candidate.image.alt === ""
                ? t("site.media.field.altNone")
                : t("site.media.field.altFrom", { alt: candidate.image.alt })}
            </p>
          </>
        )}
        onChoose={(candidate) => pick(candidate.image)}
        actions={
          <Button
            type="button"
            size="sm"
            variant="outline"
            unavailable={adding ? reason("site.media.adding.busy") : false}
            onClick={() => whileAdding(addNew)}
          >
            <ImagePlusIcon />
            {t("site.media.field.addNew")}
          </Button>
        }
        emptyText={t("site.media.field.noImages")}
      />
      {current === undefined ? null : (
        <div className="flex flex-col gap-1">
          <label htmlFor={altId} className="text-xs text-muted-foreground">
            {t("site.media.field.alt")}
          </label>
          <Input
            id={altId}
            type="text"
            aria-describedby={showCleared ? `${altClearedId} ${altHintId}` : altHintId}
            value={current.alt ?? ""}
            placeholder={
              image === undefined || image.alt === ""
                ? t("site.media.field.altNone")
                : t("site.media.field.altFrom", { alt: image.alt })
            }
            onChange={(event) => {
              const alt = event.target.value;
              // Emptied, the placement uses the image's own alt text again.
              onChange(
                alt === "" ? { mediaId: current.mediaId } : { mediaId: current.mediaId, alt },
              );
            }}
            onBlur={onCommit}
          />
          {/* Polite and always there, so a screen reader hears it as it appears. */}
          <p id={altClearedId} role="status" className="m-0 text-xs font-medium empty:hidden">
            {showCleared ? t("site.media.field.altCleared") : ""}
          </p>
          <p id={altHintId} className="m-0 text-xs text-muted-foreground">
            {t("site.media.field.altHint")}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * The Edit panel's renderer for image fields (`media` fields, as the `image` kind) in `session`
 * (R11): {@link ImageField}.
 */
export function imageFieldRenderer(context: ImageFieldContext): FieldRenderer<"image"> {
  return function SessionImageField(props: FieldRendererProps<"image">) {
    return <ImageField {...props} {...context} />;
  };
}
