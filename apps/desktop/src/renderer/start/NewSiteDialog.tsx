import {
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ScrollArea,
  Select,
  TextInput,
  ToggleGroup,
  ToggleGroupItem,
  useOpeningKey,
  useUnsavedChanges,
} from "@webforge/editor-ui";
import { formatFacts, plural, reason, t } from "@webforge/i18n";
import { optionsOf } from "@webforge/i18n/components";
import { DEFAULT_THEME, SITE_NAME_MAX } from "@webforge/model";
import { TEMPLATE_CATEGORIES, type TemplateCategory, type TemplateId } from "@webforge/templates";
import { FileIcon } from "lucide-react";
import { useId, useState } from "react";
import type { NewSiteRequest } from "../../shared/ipc/project.js";
import type { TemplateSummary } from "../../shared/ipc/templates.js";
import { CreateSiteButton, heldBy, type MakingProps, MakingStatus } from "./MakingSite.js";
import { StartingPointCard } from "./StartingPointCard.js";
import { TemplateDetails } from "./TemplateDetails.js";
import { TemplatePreview } from "./TemplatePreview.js";
import { ThemeList } from "./ThemeList.js";
import { TEMPLATE_GRID, templateName } from "./template-labels.js";

/** Props of {@link NewSiteDialog}. */
export type NewSiteDialogProps = MakingProps & {
  readonly open: boolean;
  /** The templates the app ships, as main lists them. */
  readonly templates: readonly TemplateSummary[];
  /** They couldn't be listed: said in their place (#3138). */
  readonly templatesFailed?: boolean;
  readonly onCreate: (request: NewSiteRequest) => void;
  readonly onCancel: () => void;
};

/** How the template grid is ordered (UX-29). */
const SORTS = ["name", "category"] as const;

/** One of {@link SORTS}. */
export type TemplateSort = (typeof SORTS)[number];

/**
 * The templates the grid shows: those of business type `category` (every one for `null`), by name,
 * or by business type and then name, as `names` gives them.
 */
export function arrangeTemplates<T extends { readonly category: string }>(
  templates: readonly T[],
  category: string | null,
  sort: TemplateSort,
  names: { readonly name: (template: T) => string; readonly category: (template: T) => string },
): T[] {
  return templates
    .filter((template) => category === null || template.category === category)
    .toSorted(
      (a, b) =>
        (sort === "category" ? names.category(a).localeCompare(names.category(b)) : 0) ||
        names.name(a).localeCompare(names.name(b)),
    );
}

/**
 * New Site (2.14a, F-SITE-1, LF-11, as Bootstrap Studio's New Design): the site's name and theme
 * on the left, with Create; on the right, *Blank site* and the templates, filtered by business
 * type and sorted by name or type, each with a Details preview. Choosing a template switches to
 * its theme, which can then be changed. Main makes the site; until it has answered, the dialog is
 * held as it is, so a cancelled Save window or a failure leaves every answer there (#3162).
 */
export function NewSiteDialog({ open, onCancel, ...body }: NewSiteDialogProps) {
  const opening = useOpeningKey(open);
  return (
    <Dialog
      open={open}
      held={heldBy(body.making)}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      {/* Drawn afresh for each opening, also one while the last still fades out (#2832). */}
      <DialogContent
        key={opening}
        className="flex [--dialog-height:min(44rem,var(--dialog-max-height))] h-(--dialog-height) flex-col sm:max-w-5xl"
      >
        <NewSiteBody {...body} onCancel={onCancel} />
      </DialogContent>
    </Dialog>
  );
}

function NewSiteBody({
  templates,
  templatesFailed = false,
  making,
  refused,
  onCreate,
  onCancel,
}: Omit<NewSiteDialogProps, "open">) {
  const [untitled] = useState(() => t("site.untitledName"));
  const [name, setName] = useState(untitled);
  const [theme, setTheme] = useState(DEFAULT_THEME.preset);
  const [chosen, setChosen] = useState<TemplateId | null>(null);
  const [category, setCategory] = useState<TemplateCategory | null>(null);
  const [sort, setSort] = useState<TemplateSort>("name");
  const [details, setDetails] = useState<TemplateSummary | null>(null);
  // A name typed, a template or a theme chosen: kept from a click outside, asked about on Esc (#1439).
  useUnsavedChanges(name !== untitled || chosen !== null || theme !== DEFAULT_THEME.preset);
  const themeId = useId();
  const choiceName = useId();
  const sortId = useId();

  const choose = (template: TemplateSummary | null) => {
    setChosen(template?.id ?? null);
    if (template !== null) setTheme(template.theme);
  };

  // Only the business types some template has.
  const categories = TEMPLATE_CATEGORIES.filter((each) =>
    templates.some((template) => template.category === each),
  );
  const shown = arrangeTemplates(templates, category, sort, {
    name: (template) => templateName(template.id),
    category: (template) => t(`template.category.${template.category}`),
  });
  const trimmed = name.trim();

  return (
    <form
      className="flex min-h-0 flex-1 flex-col gap-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed === "" || making !== undefined) return;
        // The name replaces the template's sample business (QS-2), in its copy as well.
        onCreate({
          name: trimmed,
          theme,
          business: {},
          ...(chosen === null ? {} : { template: chosen }),
        });
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("newSite.title")}</DialogTitle>
        <DialogDescription>{t("newSite.description")}</DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 gap-4" inert={making !== undefined}>
        <div className="flex w-60 shrink-0 flex-col gap-3">
          <TextInput
            label={t("newSite.name")}
            value={name}
            onChange={setName}
            maxLength={SITE_NAME_MAX}
            required
          />
          <fieldset aria-labelledby={themeId} className="m-0 flex min-h-0 flex-col gap-1 p-0">
            <span id={themeId} className="text-xs text-muted-foreground">
              {t("newSite.theme")}
            </span>
            <ThemeList name={`${choiceName}-theme`} value={theme} onChoose={setTheme} />
          </fieldset>
        </div>
        <ScrollArea type="auto" className="min-h-0 flex-1 rounded-md border border-border bg-panel">
          <div className="flex flex-col gap-4 p-3">
            <section className="flex flex-col gap-2">
              <h3 className="m-0 text-sm font-semibold">{t("newSite.blankHeading")}</h3>
              <div className={TEMPLATE_GRID}>
                <StartingPointCard
                  name={choiceName}
                  checked={chosen === null}
                  onChoose={() => choose(null)}
                  preview={<FileIcon className="size-8 text-muted-foreground" aria-hidden />}
                  title={t("newSite.blank")}
                  subtitle={t("newSite.blankDescription")}
                />
              </div>
            </section>
            <section className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="m-0 mr-auto text-sm font-semibold">
                  {t("newSite.templatesHeading")}
                </h3>
                <ToggleGroup
                  type="single"
                  aria-label={t("newSite.categories")}
                  value={category ?? "all"}
                  onValueChange={(next) =>
                    setCategory(categories.find((each) => each === next) ?? null)
                  }
                >
                  <ToggleGroupItem value="all">{t("newSite.category.all")}</ToggleGroupItem>
                  {categories.map((each) => (
                    <ToggleGroupItem key={each} value={each}>
                      {t(`template.category.${each}`)}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                {/* One item, so the row never wraps between the label and its list (#1448). */}
                <span className="flex shrink-0 items-center gap-2">
                  <label htmlFor={sortId} className="text-xs text-muted-foreground">
                    {t("newSite.sort")}
                  </label>
                  <Select
                    id={sortId}
                    className="w-auto"
                    options={optionsOf("newSite.sort.", SORTS)}
                    value={sort}
                    onChange={(event) =>
                      setSort(SORTS.find((each) => each === event.target.value) ?? "name")
                    }
                  />
                </span>
              </div>
              {templatesFailed ? (
                <div role="alert">
                  <EmptyState>{t("newSite.templatesFailed")}</EmptyState>
                </div>
              ) : shown.length === 0 ? (
                <EmptyState>{t("newSite.noTemplates")}</EmptyState>
              ) : (
                <div className={TEMPLATE_GRID}>
                  {shown.map((template) => (
                    <StartingPointCard
                      key={template.id}
                      name={choiceName}
                      checked={chosen === template.id}
                      onChoose={() => choose(template)}
                      preview={<TemplatePreview template={template} />}
                      title={templateName(template.id)}
                      subtitle={formatFacts([
                        t(`template.category.${template.category}`),
                        plural("newSite.pages", template.pages),
                      ])}
                      details={() => setDetails(template)}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        </ScrollArea>
      </div>
      {/* At the bottom right, as every dialog has them (#1444), not under the left column. */}
      <DialogFooter className="sm:items-end">
        <MakingStatus making={making} refused={refused} />
        <DialogCancel onClick={onCancel}>{t("newSite.cancel")}</DialogCancel>
        {/* Off without a name, saying so (#1451); the form's submit checks it too, for Enter. */}
        <CreateSiteButton
          type="submit"
          making={making}
          unavailable={trimmed === "" && reason("newSite.create.noName")}
        >
          {t("newSite.create")}
        </CreateSiteButton>
      </DialogFooter>
      <TemplateDetails
        template={details}
        onUse={(template) => {
          choose(template);
          setDetails(null);
        }}
        onClose={() => setDetails(null)}
      />
    </form>
  );
}
