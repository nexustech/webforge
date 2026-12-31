import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Loading,
} from "@webforge/editor-ui";
import { type DisabledReasonText, plural, reason, t } from "@webforge/i18n";
import { PUBLISH_DESTINATIONS_MAX, type PublishDestination } from "@webforge/model";
import { ChevronDownIcon, EyeOffIcon, type LucideIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import type { ConnectionResult, ListedDestination, PublishApi } from "../../shared/ipc/publish.js";
import { loadedOr } from "../editor/loaded.js";
import { HelpButton } from "../help/index.js";
import {
  createDestinationsController,
  type Editing,
  type NetlifySaveCalls,
} from "./destinations-controller.js";
import { connectionMessage, FileTransferDestinationForm } from "./FileTransferDestinationForm.js";
import { FirstDestination } from "./FirstDestination.js";
import { type NetlifyDestinationApi, NetlifyDestinationForm } from "./NetlifyDestinationForm.js";

/**
 * What the main process does for Netlify destinations (4.4b, 4.2's IPC): signing in and the
 * account's sites, as the Netlify dialog asks; a new site made; and a destination saved with the
 * sign-in it made, or the one saved for it.
 */
export type NetlifyPublishApi = NetlifyDestinationApi & NetlifySaveCalls;

/** What the main process does for the dialog: the site's destinations, and their tests. */
export type PublishDialogApi = Pick<
  PublishApi,
  | "destinations"
  | "saveDestination"
  | "removeDestination"
  | "testSavedDestination"
  | "testConnection"
  | "readHostKey"
  | "chooseKeyFile"
>;

/**
 * How many elements aren't published in what the dialog publishes (#1512), the outermost only, and
 * **Show**, which selects the first: none for a saved version, whose elements aren't in the open
 * site.
 */
type Unpublished = { readonly count: number; readonly show?: (() => void) | undefined };

/**
 * How many items of the open site its build will leave out (#2937), as far as is known, whether
 * that's still being found out, and **Show in Site Check**, which lists them.
 */
type LeftOut = {
  readonly count: number;
  readonly checking: boolean;
  /** It couldn't be found out: said, as nothing listed would read as nothing left out. */
  readonly unchecked: boolean;
  readonly show: () => void;
};

export type PublishDialogProps = {
  readonly open: boolean;
  /** What won't be on the website (#1512): said under the description while there's any. */
  readonly unpublished?: Unpublished | undefined;
  /** What the build will leave out (#2937): said under the destinations. None for a saved version. */
  readonly leftOut?: LeftOut | undefined;
  /**
   * The name of the saved version the destinations republish (4.6b), shown in the title, each
   * one's Publish becoming Republish; the open site is published when left out.
   */
  readonly republishing?: string;
  /**
   * Taken once, with `netlify`, `sessionId`, `notify`, `notifyClosed`, `onSaved` and `onListed`, by the
   * destinations controller made as the dialog is first drawn (#2010): a different one given later
   * isn't used. In the app, what the controller uses from them doesn't change (`publish/area.ts`).
   */
  readonly publish: PublishDialogApi;
  /** Netlify destinations (4.4b): offered in Add Destination and on the first screen. */
  readonly netlify: NetlifyPublishApi;
  /** The opening of the site this window was loaded for (R6). */
  readonly sessionId: () => string;
  /** Says what went wrong, in the window's toasts. */
  readonly notify: (message: string) => void;
  /** Says it once the dialog has closed, with a button that opens it again. */
  readonly notifyClosed: (message: string) => void;
  /** The site's web address in Site Settings, which a new host destination starts with (#1014). */
  readonly webAddress?: (() => string | undefined) | undefined;
  /** A destination was saved: Site Settings may take its web address. */
  readonly onSaved: (destination: PublishDestination) => void;
  /** The site's destinations, each time the dialog reads them: as it opens, and after a change. */
  readonly onListed: (destinations: readonly PublishDestination[]) => void;
  /** Publishes the site to `destination` (4.5); the dialog closes as it starts. */
  readonly onPublish: (destination: PublishDestination) => void;
  readonly onClose: () => void;
};

/** Publish's Add a Destination button, where the focus goes back to after a new one's form. */
const ADD_BUTTON = "[data-destination-add]";

/**
 * Where the focus goes back to as a destination's form goes (#1456): the first of `marks` found
 * and enabled, once the list has been read `after` times (a Save reads it again).
 */
type ReturnTo = { readonly marks: readonly string[]; readonly after: number };

/**
 * A line on what won't be on the website: elements that aren't published (#1512), or items a build
 * leaves out (#2937). Its button, if any, closes the dialog and shows them.
 */
function NotOnWebsiteLine({
  icon: Icon,
  text,
  show,
  onClose,
}: {
  readonly icon: LucideIcon;
  readonly text: string;
  readonly show: { readonly label: string; readonly run: () => void } | undefined;
  readonly onClose: () => void;
}) {
  return (
    <div data-not-on-website="" className="flex items-center gap-2 text-sm text-muted-foreground">
      <Icon className="size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1">{text}</p>
      {show === undefined ? null : (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            onClose();
            show.run();
          }}
        >
          {show.label}
        </Button>
      )}
    </div>
  );
}

/** What the dialog's focus can start on: its buttons, links and fields, as the dialog's own. */
const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Starts the dialog's focus where it started before the lines about what won't be on the website
 * (#1512, #2937): on the first thing past them, so Enter as it opens never closes it with **Show**.
 * Without either line, the dialog's own first focus.
 */
function focusPastNotes(event: Event): void {
  const content = event.target;
  if (!(content instanceof HTMLElement)) return;
  if (content.querySelector("[data-not-on-website]") === null) return;
  const first = [...content.querySelectorAll<HTMLElement>(FOCUSABLE)].find(
    (element) => element.closest("[data-not-on-website]") === null,
  );
  if (first === undefined) return;
  event.preventDefault();
  first.focus();
}

/** The dialog's one primary (#1744): the Publish of the destination last published to. */
const PRIMARY = "[data-publish-primary]:not([aria-disabled='true'])";

/**
 * Why a destination can't be published to, while it can't (#2187): its sign-in isn't saved here,
 * or a Netlify one has no site made yet (4.4b).
 */
function publishRefusal({
  destination,
  signIn,
}: ListedDestination): DisabledReasonText | undefined {
  if (signIn === "changed") return reason("publish.run.passwordChanged");
  if (signIn !== "saved") return reason("publish.run.signInFirst");
  if (destination.kind === "netlify" && destination.siteId === undefined) {
    return reason("publish.run.noNetlifySite");
  }
  return undefined;
}

/**
 * The destination whose Publish is the dialog's one primary (#1744): the one the site was last
 * published to, even while it needs its password again, so the coloured Publish never moves to
 * another host. While none was (or it's been removed since), the first that `canPublish`, else the first.
 */
function primaryOf(
  listed: readonly ListedDestination[],
  canPublish: (each: ListedDestination) => boolean,
): string | undefined {
  return (
    listed.find(({ lastPublished }) => lastPublished === true) ??
    listed.find(canPublish) ??
    listed[0]
  )?.destination.id;
}

/**
 * Publish (F-PB-1, 4.4a): the site's publish destinations, several allowed, each with its name,
 * host and folder, and whether this computer has its password. Add one, edit it, test it or
 * remove it; 4.3's form adds and edits them. Publish, each one's first action, publishes the site
 * there (4.5) once this computer has its password; or, from Version History, Republish publishes
 * a saved version there (4.6b).
 */
export function PublishDialog({
  open,
  unpublished,
  leftOut,
  republishing,
  publish,
  netlify,
  sessionId,
  notify,
  notifyClosed,
  webAddress,
  onSaved,
  onListed,
  onPublish,
  onClose,
}: PublishDialogProps) {
  const firstForm = useId();
  // Where the focus goes back to as the form goes (#1456), once the list has been read so often.
  const returnTo = useRef<ReturnTo | undefined>(undefined);
  const content = useRef<HTMLDivElement>(null);
  // Whether the focus is still where the dialog put it as it opened, to go to the primary once
  // the list is read (#1744), so Enter publishes there; not once the person has moved it.
  const focusPrimary = useRef(false);
  // Made once, with what the dialog is first drawn with (#2010): `notify` and `onListed` made anew
  // on a drawing read nothing again, as #2007 made them once for the same reason.
  const [destinations] = useState(() =>
    createDestinationsController({
      publish,
      netlify,
      sessionId,
      notify,
      notifyClosed,
      onListed,
      onSaved,
    }),
  );
  const listed = useStore(destinations.state, (state) => state.listed);
  const editing = useStore(destinations.state, (state) => state.editing);
  const firstAnswer = useStore(destinations.state, (state) => state.firstAnswer);
  const removing = useStore(destinations.state, (state) => state.removing);
  const tests = useStore(destinations.state, (state) => state.tests);
  const refused = useStore(destinations.state, (state) => state.refused);
  const unsureSites = useStore(destinations.state, (state) => state.unsureSites);
  const saved = useStore(destinations.state, (state) => state.saved);

  /** Draws `next`'s form in place of the list, the focus to come back to `from` after it. */
  const edit = (next: Editing, from: string) => {
    returnTo.current = { marks: [from, ADD_BUTTON], after: 0 };
    destinations.edit(next);
  };

  // Back to the list after a Save: the focus to its row, once the list is read again. A layout
  // effect, declared first, so the one below finds it in the same commit as the form going.
  useLayoutEffect(() => {
    if (saved === undefined) return;
    returnTo.current = {
      marks: [`[data-destination-edit="${saved.id}"]`, ADD_BUTTON],
      after: saved.after,
    };
  }, [saved]);

  // Back on the list, the focus returns to what opened the form (the row's Edit, the card, or Add),
  // or after a Save to the saved row. After the commit, so the form's going, which drops the focus
  // it had, can't undo it; and again as the list is read, until it's there.
  // biome-ignore lint/correctness/useExhaustiveDependencies: tried again as the list is read.
  useEffect(() => {
    const target = returnTo.current;
    if (
      editing !== undefined ||
      target === undefined ||
      destinations.state.getState().reads < target.after
    ) {
      return undefined;
    }
    // The list couldn't be read: neither the row nor Add is drawn, so it gives up, and a later read
    // (a late save's, a removal's) doesn't move the focus the person has had since (#2474).
    if (listed.status === "failed") {
      returnTo.current = undefined;
      return undefined;
    }
    const later = setTimeout(() => {
      for (const mark of target.marks) {
        const found = content.current?.querySelector<HTMLElement>(mark);
        if (found === null || found === undefined || found.matches(":disabled")) continue;
        found.focus();
        if (found.ownerDocument.activeElement === found) returnTo.current = undefined;
        return;
      }
    }, 0);
    return () => clearTimeout(later);
  }, [editing, listed]);

  // The first list read after opening puts the focus on the primary, as the first destination's
  // card takes it (#1750): the dialog opened before the list was read. Enter then publishes there.
  useEffect(() => {
    if (!focusPrimary.current || listed.status !== "ready" || returnTo.current !== undefined) {
      return undefined;
    }
    const later = setTimeout(() => {
      focusPrimary.current = false;
      content.current?.querySelector<HTMLElement>(PRIMARY)?.focus();
    }, 0);
    return () => clearTimeout(later);
  }, [listed]);

  // Read afresh each time the dialog opens, and after each change; a read it closes on, or that
  // the dialog's going leaves, changes nothing.
  useEffect(() => {
    if (!open) return undefined;
    destinations.open();
    return destinations.close;
  }, [open, destinations]);
  useEffect(() => destinations.dispose, [destinations]);

  const edited = editing?.listed;
  const editedSettings =
    edited?.destination.kind === "file-transfer" ? edited.destination.settings : undefined;
  const editedNetlify = edited?.destination.kind === "netlify" ? edited.destination : undefined;
  // None yet (#1014): the first screen's cards in place of the list.
  const none = listed.status === "ready" && listed.value.length === 0;
  // Why Add Destination is off, to the keyboard too (#1451): for the moment the list is read
  // (#2023), or at the limit. A list that can't be read hides it, and says so.
  const whyNotAdd =
    listed.status === "loading"
      ? reason("publish.destinations.add.reading")
      : loadedOr(listed, []).length >= PUBLISH_DESTINATIONS_MAX
        ? reason("publish.destinations.failed.full", { max: PUBLISH_DESTINATIONS_MAX })
        : false;

  const primaryId = primaryOf(loadedOr(listed, []), (each) => publishRefusal(each) === undefined);

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
        <DialogContent
          ref={content}
          // One width for the list and a destination's form, so nothing jumps sideways between
          // them (#1456); a column while the form shows, so its fields can scroll.
          className={editing === undefined ? "sm:max-w-2xl" : "flex flex-col sm:max-w-2xl"}
          onOpenAutoFocus={(event) => {
            const primary = content.current?.querySelector<HTMLElement>(PRIMARY);
            focusPrimary.current = primary === null || primary === undefined;
            if (focusPrimary.current) return focusPastNotes(event);
            event.preventDefault();
            primary?.focus();
          }}
          // The person moved the focus: the list's arrival leaves it be.
          onKeyDownCapture={() => {
            focusPrimary.current = false;
          }}
          onPointerDownCapture={() => {
            focusPrimary.current = false;
          }}
          // Closed (from the form too, by Esc or the X), it opens on its list next time, with
          // nothing of the form kept: not as it closes, which would draw the list as it fades.
          onCloseAutoFocus={() => {
            destinations.reset();
            returnTo.current = undefined;
          }}
        >
          {/*
            A destination's form is a step of this dialog (#1456): drawn in place of the list, with
            its own title, and Back to the list. Drawn only while it shows, so each time starts
            afresh: no key or trust from the last.
          */}
          {editing?.kind === "netlify" ? (
            <NetlifyDestinationForm
              {...(editedNetlify === undefined || edited === undefined
                ? {}
                : {
                    editing: {
                      id: editedNetlify.id,
                      name: editedNetlify.name,
                      siteId: editedNetlify.siteId,
                      signedIn: edited.signIn === "saved",
                    },
                  })}
              netlify={netlify}
              refused={refused}
              unsureSites={unsureSites}
              onSave={destinations.saveNetlify}
              onBack={destinations.leave}
            />
          ) : editing?.kind === "file-transfer" ? (
            <FileTransferDestinationForm
              destination={editedSettings}
              name={edited?.destination.name}
              webAddress={edited === undefined ? webAddress?.() : undefined}
              savedSignIn={edited?.signIn === "saved"}
              trust={edited?.trust}
              publish={publish}
              testSaved={
                edited === undefined
                  ? undefined
                  : (settings, trust) =>
                      destinations.testSaved(edited.destination.id, settings, trust)
              }
              refused={refused}
              onSave={destinations.save}
              onBack={destinations.leave}
            />
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>
                  {republishing === undefined
                    ? t("publish.destinations.title")
                    : t("publish.republish.title", { name: republishing })}
                </DialogTitle>
                <DialogDescription>
                  {republishing === undefined
                    ? t("publish.destinations.description")
                    : t("publish.republish.description")}
                </DialogDescription>
              </DialogHeader>
              {unpublished === undefined || unpublished.count === 0 ? null : (
                <NotOnWebsiteLine
                  icon={EyeOffIcon}
                  text={plural(
                    republishing === undefined
                      ? "publish.unpublished"
                      : "publish.unpublished.version",
                    unpublished.count,
                  )}
                  show={
                    unpublished.show && {
                      label: t("publish.unpublished.show"),
                      run: unpublished.show,
                    }
                  }
                  onClose={onClose}
                />
              )}
              <Loading busy={listed.status === "loading"} className="items-start">
                {t("publish.destinations.loading")}
              </Loading>
              {listed.status === "loading" ? (
                // The status that says it couldn't be read, there and empty while it's read: words
                // put in a status already there are read out; a status added with them often isn't.
                <p role="status" className="sr-only" />
              ) : listed.status === "failed" ? (
                <p role="status" className="text-sm text-destructive-text">
                  {t("publish.destinations.unreadable")}
                </p>
              ) : none ? (
                <FirstDestination
                  id={firstForm}
                  chosen={firstAnswer}
                  onChoose={destinations.chooseFirst}
                  onAdd={(kind) =>
                    // Back to its card, found by its answer (#1456).
                    edit({ kind, listed: undefined }, `input[type="radio"][value="${kind}"]`)
                  }
                />
              ) : (
                <ul className="space-y-2">
                  {listed.value.map((each) => (
                    <DestinationRow
                      key={each.destination.id}
                      listed={each}
                      primary={each.destination.id === primaryId}
                      test={tests[each.destination.id]}
                      republish={republishing !== undefined}
                      onTest={() => destinations.test(each)}
                      onPublish={() => onPublish(each.destination)}
                      onEdit={() =>
                        edit(
                          { kind: each.destination.kind, listed: each },
                          `[data-destination-edit="${each.destination.id}"]`,
                        )
                      }
                      onRemove={() => destinations.askRemove(each)}
                    />
                  ))}
                </ul>
              )}
              {/* Under the destinations, so none of their buttons moves when it comes. */}
              {leftOut === undefined || leftOut.count === 0 ? null : (
                <NotOnWebsiteLine
                  icon={TriangleAlertIcon}
                  text={plural("publish.leftOut", leftOut.count)}
                  show={{ label: t("siteCheck.report.show"), run: leftOut.show }}
                  onClose={onClose}
                />
              )}
              {/* Beside the count too: until it's done, there may be more on pages not opened yet. */}
              {leftOut === undefined ? null : (
                <Loading busy={leftOut.checking} className="items-start">
                  {t("publish.leftOut.checking")}
                </Loading>
              )}
              {leftOut?.unchecked === true ? (
                <p role="alert" className="m-0 text-sm">
                  {t("publish.leftOut.unchecked")}
                </p>
              ) : null}
              <DialogFooter>
                {listed.status === "failed" || none ? null : (
                  // Which kind of destination (4.4b): a web host with a control panel, or Netlify. The
                  // first one is chosen from cards instead (#1014).
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      {/* Unavailable holds the menu closed too, as Radix opens it on pointer down. */}
                      <Button variant="outline" unavailable={whyNotAdd} data-destination-add="">
                        {t("publish.destinations.add")}
                        <ChevronDownIcon aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onSelect={() =>
                          edit({ kind: "file-transfer", listed: undefined }, ADD_BUTTON)
                        }
                      >
                        {t("publish.destinations.add.fileTransfer")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => edit({ kind: "netlify", listed: undefined }, ADD_BUTTON)}
                      >
                        {t("publish.destinations.add.netlify")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                <DialogCancel onClick={onClose}>{t("publish.destinations.close")}</DialogCancel>
                {none ? (
                  // Goes on with the first screen's chosen answer (#1750).
                  <Button type="submit" form={firstForm}>
                    {t("publish.first.next")}
                  </Button>
                ) : null}
              </DialogFooter>
            </>
          )}
          {/* Last, so the dialog's own first control still takes the focus as it opens. */}
          <HelpButton topic="publish" className="absolute top-2.5 right-9" />
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={removing !== undefined}
        title={t("publish.destinations.removeTitle", { name: removing?.destination.name ?? "" })}
        description={t("publish.destinations.removeBody")}
        confirm={t("publish.destinations.removeConfirm")}
        cancel={t("publish.destinations.removeCancel")}
        destructive
        onConfirm={() => {
          if (removing !== undefined) destinations.remove(removing);
        }}
        onCancel={destinations.cancelRemove}
      />
    </>
  );
}

/** One destination: its name, where it is, whether its password is here, and its actions. */
function DestinationRow({
  listed,
  test,
  primary,
  republish,
  onPublish,
  onTest,
  onEdit,
  onRemove,
}: {
  readonly listed: ListedDestination;
  readonly test: ConnectionResult | "testing" | undefined;
  /** Its Publish is the dialog's one primary (#1744); the others' are secondary. */
  readonly primary: boolean;
  /** Its first action republishes a saved version, rather than publishing the site (4.6b). */
  readonly republish: boolean;
  readonly onPublish: () => void;
  readonly onTest: () => void;
  readonly onEdit: () => void;
  readonly onRemove: () => void;
}) {
  const { destination, signIn } = listed;
  const { name } = destination;
  const refusal = publishRefusal(listed);
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-border p-3">
      <div className="min-w-0 flex-1 basis-64 space-y-1 text-sm">
        <p className="font-medium">{name}</p>
        <p className="break-all text-muted-foreground">
          {destination.kind === "file-transfer"
            ? t("publish.destinations.where", {
                host: destination.settings.host,
                folder: destination.settings.folder,
              })
            : destination.url === undefined
              ? t("publish.destinations.netlify")
              : t("publish.destinations.netlifySite", { url: destination.url })}
        </p>
        {signIn !== "saved" && (
          <p className="text-muted-foreground">
            {t(
              signIn === "changed"
                ? "publish.destinations.signIn.changed"
                : "publish.destinations.signIn.none",
            )}
          </p>
        )}
        <p role="status" aria-live="polite">
          {test === "testing" && t("publish.destinations.testing")}
          {test !== undefined && test !== "testing" && (
            <span className={test.ok ? "text-success" : "text-destructive-text"}>
              {connectionMessage(test)}
            </span>
          )}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={primary ? "default" : "secondary"}
          data-publish-primary={primary ? "" : undefined}
          aria-label={
            republish
              ? t("publish.republish.button.label", { name })
              : t("publish.run.publish.label", { name })
          }
          unavailable={refusal ?? false}
          onClick={onPublish}
        >
          {republish ? t("publish.republish.button") : t("publish.run.publish")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-label={t("publish.destinations.test.label", { name })}
          unavailable={
            refusal ?? (test === "testing" && reason("publish.destinations.testing.reason"))
          }
          onClick={onTest}
        >
          {t("publish.destinations.test")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-label={t("publish.destinations.edit.label", { name })}
          data-destination-edit={destination.id}
          onClick={onEdit}
        >
          {t("publish.destinations.edit")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label={t("publish.destinations.remove.label", { name })}
          onClick={onRemove}
        >
          {t("publish.destinations.remove")}
        </Button>
      </div>
    </li>
  );
}
