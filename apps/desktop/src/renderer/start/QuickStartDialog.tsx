import {
  Button,
  Check,
  ChoiceCard,
  ColourPicker,
  cn,
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Form,
  type FormState,
  ScrollArea,
  Select,
  TextInput,
  ToggleGroup,
  ToggleGroupItem,
  useForm,
  useOpeningKey,
  useUnsavedChanges,
} from "@webforge/editor-ui";
import { formatFacts, plural, reason, t } from "@webforge/i18n";
import { DEFAULT_THEME, SITE_DESCRIPTION_MAX, SITE_NAME_MAX, sameJson } from "@webforge/model";
import { type BusinessDetails, TEMPLATE_CATEGORIES } from "@webforge/templates";
import { hexOf, type ImageColour, imageColours } from "@webforge/themes";
import { FileIcon, ImageIcon } from "lucide-react";
import { type ChangeEvent, useEffect, useId, useRef, useState } from "react";
import { BUSINESS_ABOUT_MAX, type NewSiteRequest } from "../../shared/ipc/project.js";
import type { TemplateSummary } from "../../shared/ipc/templates.js";
import { SITE_LANGUAGES } from "../../shared/site-languages.js";
import { QUICK_START_STEPS } from "../../shared/usage.js";
import { presetName } from "../shell/theme-names.js";
import { recipeName } from "../site/index.js";
import { languageOptions } from "../site-settings/index.js";
import { readPixels } from "../theme/index.js";
import { recordUsage } from "../usage.js";
import { CreateSiteButton, heldBy, type MakingProps, MakingStatus } from "./MakingSite.js";
import {
  emptyAnswers,
  languageNote,
  palettesFor,
  type QuickStartAnswers,
  type QuickStartColours,
  quickStartRequest,
  recipesOffered,
  templatesOf,
  themeOf,
  withCategory,
  withTemplate,
} from "./quick-start.js";
import {
  type DetailsValues,
  detailsAnswers,
  detailsSpec,
  detailsValuesOf,
  EMPTY_DETAILS,
  type StyleBriefValues,
  styleBriefSpec,
} from "./quick-start-form.js";
import { StartingPointCard } from "./StartingPointCard.js";
import { TemplateDetails } from "./TemplateDetails.js";
import { TemplatePreview } from "./TemplatePreview.js";
import { ThemeList, ThemeSwatches } from "./ThemeList.js";
import { TEMPLATE_GRID, templateName } from "./template-labels.js";

/** One of {@link QUICK_START_STEPS}. */
export type QuickStartStep = (typeof QUICK_START_STEPS)[number];

/** Props of {@link QuickStartDialog}. */
export type QuickStartDialogProps = MakingProps & {
  readonly open: boolean;
  /** The templates the app ships, as main lists them. */
  readonly templates: readonly TemplateSummary[];
  /** They couldn't be listed: said where they'd be chosen (#3138). */
  readonly templatesFailed?: boolean;
  /** Makes the site; `step` is the one it was asked for from. */
  readonly onCreate: (request: NewSiteRequest, step: QuickStartStep) => void;
  /** Opens a template's finished example site instead (PG-3). */
  readonly onTryExample: (template: TemplateSummary) => void;
  /** Opens New Site instead (QS-4): *Choose a template yourself*. */
  readonly onChooseTemplate: () => void;
  readonly onCancel: () => void;
  /** Reads a picture's pixels; drawn on a canvas by default. */
  readonly read?: (url: string) => Promise<ArrayLike<number>>;
  /** The step it opens on: the first, but for stories and an AI app's brief. */
  readonly initialStep?: QuickStartStep;
  /** The answers it opens with: none, but for an AI app's brief (4.12a), filled in to check. */
  readonly initialAnswers?: QuickStartAnswers;
  /**
   * Whether *Your business* asks *Tell us about your business* (QS-7, #873): while the assistant
   * is on, which drafts the pages' words from it once the site opens.
   */
  readonly askAbout?: boolean;
  /**
   * The language a new site starts in, which *Site language* shows first (#3150). Asked with
   * `askAbout`; not asked while it's unknown.
   */
  readonly siteLanguage?: string | undefined;
};

/**
 * The quick start (QS-1, 3.11b): four steps, *Your business*, *A look*, *Pages* and *Colours and
 * details*, whose answers drive the next step's choices; any can be skipped, and Create makes the
 * site from any step, with what's left as the template has it (QS-6). A dialog in New Site's layout
 * (LF-11). Main makes the site, with the person's business in place of the template's (QS-2); until
 * it has answered, the dialog is held as it is, as New Site's is (#3162).
 */
export function QuickStartDialog({ open, ...body }: QuickStartDialogProps) {
  // The step shown, for where the quick start was put away (5.40's usage summary).
  const shown = useRef<QuickStartStep>(body.initialStep ?? "business");
  const cancel = () => {
    recordUsage({ kind: "quickStart", outcome: "cancelled", step: shown.current });
    body.onCancel();
  };
  // Each opening, and each brief, starts afresh: one shown while the last is still fading out finds
  // its content there, answers and all. As it closes nothing changes, so it fades out as it was.
  const opening = useOpeningKey(open, body.initialAnswers);
  return (
    <Dialog
      open={open}
      held={heldBy(body.making)}
      onOpenChange={(next) => {
        if (!next) cancel();
      }}
    >
      <DialogContent
        key={opening}
        className="flex [--dialog-height:min(44rem,var(--dialog-max-height))] h-(--dialog-height) flex-col sm:max-w-5xl"
      >
        <QuickStartBody
          {...body}
          onCancel={cancel}
          onShown={(step) => {
            shown.current = step;
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function QuickStartBody({
  templates,
  templatesFailed = false,
  onCreate,
  onTryExample,
  onChooseTemplate,
  onCancel,
  read = readPixels,
  initialStep = "business",
  initialAnswers,
  askAbout = false,
  siteLanguage,
  making,
  refused,
  onShown,
}: Omit<QuickStartDialogProps, "open"> & {
  /** Told each step as it's shown. */
  readonly onShown: (step: QuickStartStep) => void;
}) {
  const untitled = t("site.untitledName");
  const [started] = useState(() => initialAnswers ?? emptyAnswers());
  const [answers, setAnswers] = useState(started);
  const [step, setStep] = useState(QUICK_START_STEPS.indexOf(initialStep));
  const [spec] = useState(detailsSpec);
  const details = useForm(
    spec,
    initialAnswers === undefined ? EMPTY_DETAILS : detailsValuesOf(initialAnswers),
  );
  // The style brief an AI app's brief gave (AS-1, #2773); asked only then, and still once cleared.
  const [briefSpec] = useState(styleBriefSpec);
  const styleBrief = useForm(briefSpec, { styleBrief: started.styleBrief });
  // Kept while the person moves between steps: the logo's colours once read, and their own colour.
  const [logo, setLogo] = useState<readonly ImageColour[] | null>(null);
  const [hex, setHex] = useState(() =>
    initialAnswers?.colours.kind === "colour"
      ? initialAnswers.colours.hex
      : hexOf(DEFAULT_THEME.colors.primary),
  );
  // An answer given, or a detail typed: a click outside keeps them, and Esc or the X asks (#1439).
  useUnsavedChanges(details.changed || styleBrief.changed || !sameJson(answers, started));
  const last = step === QUICK_START_STEPS.length - 1;
  const change = (patch: Partial<QuickStartAnswers>) =>
    setAnswers((current) => ({ ...current, ...patch }));

  const create = () => {
    // Details typed in the wrong form, or a style brief too long, stop it, on the step that shows
    // them: both are checked, so each problem is marked at once.
    const checked = [styleBrief.submit(), details.submit()];
    if (checked.some((each) => !each.ok)) {
      setStep(QUICK_START_STEPS.length - 1);
      return;
    }
    onCreate(
      quickStartRequest(
        { ...answers, ...styleBrief.values, ...detailsAnswers(details.values) },
        untitled,
      ),
      current,
    );
  };
  const held = heldBy(making);

  const current = QUICK_START_STEPS[step] ?? "business";
  useEffect(() => onShown(current), [current, onShown]);
  return (
    <form
      className="flex min-h-0 flex-1 flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (making !== undefined) return;
        if (last) create();
        else setStep(step + 1);
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("quickStart.title")}</DialogTitle>
        <DialogDescription>{t("quickStart.description")}</DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-4" inert={making !== undefined}>
        <StepList step={step} onStep={setStep} />
        {current === "business" ? (
          <BusinessStep
            answers={answers}
            askAbout={askAbout}
            siteLanguage={siteLanguage}
            onChange={change}
            onCategory={(category) => setAnswers((now) => withCategory(now, category, templates))}
          />
        ) : current === "look" ? (
          <LookStep
            answers={answers}
            templates={templates}
            templatesFailed={templatesFailed}
            onTemplate={(template) => setAnswers((now) => withTemplate(now, template))}
            onTheme={(theme) => change({ theme })}
            onTryExample={onTryExample}
          />
        ) : current === "pages" ? (
          <PagesStep answers={answers} templates={templates} onChange={change} />
        ) : (
          <DetailsStep
            answers={answers}
            details={details}
            {...(started.styleBrief === "" ? {} : { styleBrief })}
            logo={logo}
            hex={hex}
            read={read}
            onColours={(colours) => change({ colours })}
            onLogo={(colours) => {
              setLogo(colours);
              change({ colours: { kind: "logo", colours } });
            }}
            onHex={(next) => {
              setHex(next);
              change({ colours: { kind: "colour", hex: next } });
            }}
          />
        )}
      </div>
      <DialogFooter className="items-center sm:items-end">
        <Button
          type="button"
          variant="link"
          className="mr-auto"
          unavailable={held}
          onClick={onChooseTemplate}
        >
          {t("quickStart.chooseTemplate")}
        </Button>
        <MakingStatus making={making} refused={refused} />
        {/* Other actions, Cancel, then Back beside the primary, the pair people step with (#1444). */}
        {last ? null : (
          <CreateSiteButton type="button" variant="outline" making={making} onClick={create}>
            {t("quickStart.create")}
          </CreateSiteButton>
        )}
        <DialogCancel onClick={onCancel}>{t("quickStart.cancel")}</DialogCancel>
        {step === 0 ? null : (
          <Button
            type="button"
            variant="outline"
            unavailable={held}
            onClick={() => setStep(step - 1)}
          >
            {t("quickStart.back")}
          </Button>
        )}
        {last ? (
          <CreateSiteButton type="submit" making={making}>
            {t("quickStart.create")}
          </CreateSiteButton>
        ) : (
          <Button type="submit" unavailable={held}>
            {t("quickStart.next")}
          </Button>
        )}
      </DialogFooter>
    </form>
  );
}

/** The steps, the one shown marked, each a button that goes to it: none has to be done first. */
function StepList({
  step,
  onStep,
}: {
  readonly step: number;
  readonly onStep: (step: number) => void;
}) {
  return (
    <ol aria-label={t("quickStart.steps")} className="m-0 grid list-none grid-cols-4 gap-3 p-0">
      {QUICK_START_STEPS.map((id, index) => (
        <li key={id}>
          <button
            type="button"
            aria-current={index === step ? "step" : undefined}
            onClick={() => onStep(index)}
            className={cn(
              "flex w-full flex-col gap-0.5 border-t-2 pt-2 text-left text-sm",
              "focus-visible:focus-ring",
              index <= step ? "border-selected-edge" : "border-border",
              index === step ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            <span className="text-xs font-normal text-muted-foreground">
              {t("quickStart.stepOf", { step: index + 1, total: QUICK_START_STEPS.length })}
            </span>
            {t(`quickStart.step.${id}`)}
          </button>
        </li>
      ))}
    </ol>
  );
}

/**
 * *Your business*: the business type, the name and one line of what it does; while the assistant
 * is on, a paragraph about the business, for it to write the pages' words from (QS-7), and the
 * language to write them in (#3150).
 */
function BusinessStep({
  answers,
  askAbout,
  siteLanguage,
  onChange,
  onCategory,
}: {
  readonly answers: QuickStartAnswers;
  readonly askAbout: boolean;
  readonly siteLanguage: string | undefined;
  readonly onChange: (patch: Partial<QuickStartAnswers>) => void;
  readonly onCategory: (category: QuickStartAnswers["category"]) => void;
}) {
  const typeId = useId();
  return (
    <ScrollArea type="auto" className="min-h-0 flex-1">
      <div className="flex max-w-2xl flex-col gap-5 p-px">
        <div className="flex flex-col gap-2">
          <p id={typeId} className="m-0 text-sm font-medium">
            {t("quickStart.businessType")}
          </p>
          <ToggleGroup
            type="single"
            aria-labelledby={typeId}
            // Its edge is every toggle row's, at 3:1 (#1453, #1683): here it hugs its choices.
            className="flex-wrap justify-start self-start"
            value={answers.category ?? ""}
            onValueChange={(next) =>
              onCategory(TEMPLATE_CATEGORIES.find((each) => each === next) ?? null)
            }
          >
            {TEMPLATE_CATEGORIES.map((each) => (
              <ToggleGroupItem key={each} value={each} className="h-9 px-3 text-sm">
                {t(`template.category.${each}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <TextInput
          label={t("quickStart.name")}
          // Empty, not filled in with a name to delete (#1167), and with no placeholder, which
          // would read as a name typed in: its hint says what an empty one is called (#1453).
          hint={t("quickStart.nameHint", { name: t("site.untitledName") })}
          value={answers.name}
          onChange={(name) => onChange({ name })}
          maxLength={SITE_NAME_MAX}
        />
        <TextInput
          label={t("quickStart.whatYouDo")}
          hint={t("quickStart.whatYouDoHint")}
          value={answers.whatYouDo}
          onChange={(whatYouDo) => onChange({ whatYouDo })}
          maxLength={SITE_DESCRIPTION_MAX}
        />
        {askAbout ? (
          <TextInput
            label={t("quickStart.about")}
            hint={t("quickStart.aboutHint")}
            value={answers.about}
            onChange={(about) => onChange({ about })}
            maxLength={BUSINESS_ABOUT_MAX}
            multiline
          />
        ) : null}
        {askAbout && siteLanguage !== undefined ? (
          <SiteLanguageField answers={answers} starting={siteLanguage} onChange={onChange} />
        ) : null}
      </div>
    </ScrollArea>
  );
}

/**
 * *Site language* (#3150): Site Settings' list, on the language the site would start in anyway, and
 * under any that isn't English, what will be in it.
 */
function SiteLanguageField({
  answers,
  starting,
  onChange,
}: {
  readonly answers: QuickStartAnswers;
  readonly starting: string;
  readonly onChange: (patch: Partial<QuickStartAnswers>) => void;
}) {
  const note = languageNote(answers);
  const hint =
    note === undefined
      ? undefined
      : [
          t(note.written ? "quickStart.languageNote" : "quickStart.languageNoteEmpty"),
          ...(note.rightToLeft ? [t("quickStart.languageLeftToRight")] : []),
        ].join(" ");
  const field = useRef<HTMLDivElement>(null);
  // Set as the person chooses, so coming back to the step scrolls nothing.
  const choosing = useRef(false);
  const { language } = answers;
  // The field is the step's last, and its note opens under it: below what's in view in a small
  // window, unless it's brought there.
  useEffect(() => {
    if (language === null || !choosing.current) return;
    choosing.current = false;
    field.current?.scrollIntoView?.({ block: "nearest" });
  }, [language]);
  return (
    <div ref={field}>
      <Field label={t("quickStart.language")} hint={hint}>
        {(control) => (
          <Select
            {...control}
            options={languageOptions(starting)}
            value={language ?? starting}
            onChange={(event) => {
              const { value } = event.currentTarget;
              // Back on the one it starts on is no choice: main makes the site as it would have.
              const chosen = SITE_LANGUAGES.find((each) => each === value && each !== starting);
              choosing.current = true;
              onChange({ language: chosen ?? null });
            }}
          />
        )}
      </Field>
    </div>
  );
}

/**
 * *A look*: the business type's templates as pictures (every template while no type is chosen),
 * Blank, *Try an example* where the type has one, and the theme, which a template sets first.
 */
function LookStep({
  answers,
  templates,
  templatesFailed,
  onTemplate,
  onTheme,
  onTryExample,
}: {
  readonly answers: QuickStartAnswers;
  readonly templates: readonly TemplateSummary[];
  readonly templatesFailed: boolean;
  readonly onTemplate: (template: TemplateSummary | null) => void;
  readonly onTheme: (theme: string) => void;
  readonly onTryExample: (template: TemplateSummary) => void;
}) {
  const [details, setDetails] = useState<TemplateSummary | null>(null);
  const themeId = useId();
  const choiceName = useId();
  const shown = templatesOf(templates, answers.category);
  const example = shown.find((template) => template.example);
  return (
    <div className="flex min-h-0 flex-1 gap-4">
      <fieldset aria-labelledby={themeId} className="m-0 flex w-60 shrink-0 flex-col gap-1 p-0">
        <span id={themeId} className="text-xs text-muted-foreground">
          {t("quickStart.theme")}
        </span>
        <ThemeList name={`${choiceName}-theme`} value={answers.theme} onChoose={onTheme} />
      </fieldset>
      <ScrollArea type="auto" className="min-h-0 flex-1 rounded-md border border-border bg-panel">
        <div className="flex flex-col gap-3 p-3">
          <h3 className="m-0 text-sm font-semibold">
            {answers.category === null
              ? t("quickStart.templates")
              : t("quickStart.templatesFor", {
                  type: t(`template.category.${answers.category}`),
                })}
          </h3>
          {example === undefined ? null : (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm">
              <span className="mr-auto">
                {t("quickStart.exampleText", { name: templateName(example.id) })}
              </span>
              <Button type="button" variant="outline" onClick={() => onTryExample(example)}>
                {t("quickStart.tryExample")}
              </Button>
            </div>
          )}
          {templatesFailed ? <EmptyState>{t("newSite.templatesFailed")}</EmptyState> : null}
          <div className={TEMPLATE_GRID}>
            {shown.map((template) => (
              <StartingPointCard
                key={template.id}
                name={choiceName}
                checked={answers.template === template.id}
                onChoose={() => onTemplate(template)}
                preview={<TemplatePreview template={template} />}
                title={templateName(template.id)}
                // Its business type only while every type's are shown: the heading names it otherwise.
                subtitle={
                  answers.category === null
                    ? formatFacts([
                        t(`template.category.${template.category}`),
                        plural("newSite.pages", template.pages),
                      ])
                    : plural("newSite.pages", template.pages)
                }
                details={() => setDetails(template)}
              />
            ))}
            <StartingPointCard
              name={choiceName}
              checked={answers.template === null}
              onChoose={() => onTemplate(null)}
              preview={<FileIcon className="size-8 text-muted-foreground" aria-hidden />}
              title={t("newSite.blank")}
              subtitle={t("newSite.blankDescription")}
            />
          </div>
        </div>
      </ScrollArea>
      <TemplateDetails
        template={details}
        onUse={(template) => {
          onTemplate(template);
          setDetails(null);
        }}
        onClose={() => setDetails(null)}
      />
    </div>
  );
}

/**
 * *Pages*: separate pages or one page (GA10, 5.9); the template's pages, ticked, the home page
 * always kept; then the business type's page recipes (QS-3), unticked. On one page, the pages kept
 * become its sections, in this order.
 */
function PagesStep({
  answers,
  templates,
  onChange,
}: {
  readonly answers: QuickStartAnswers;
  readonly templates: readonly TemplateSummary[];
  readonly onChange: (patch: Partial<QuickStartAnswers>) => void;
}) {
  const template = templates.find((each) => each.id === answers.template);
  const offered = recipesOffered(answers.category);
  const onePageText = template?.pageList.some(
    (page) => page.staysPage && !answers.leaveOut.includes(page.id),
  )
    ? "quickStart.onePageTextPrivacy"
    : "quickStart.onePageText";
  const leaveOut = (id: string, out: boolean) =>
    onChange({
      leaveOut: out ? [...answers.leaveOut, id] : answers.leaveOut.filter((each) => each !== id),
    });
  // In the recipes' own order, whichever was ticked first.
  const tick = (id: string, ticked: boolean) =>
    onChange({
      recipes: offered
        .map((recipe) => recipe.id)
        .filter((each) => (each === id ? ticked : answers.recipes.includes(each))),
    });
  return (
    <ScrollArea type="auto" className="min-h-0 flex-1">
      <div className="flex max-w-2xl flex-col gap-5 p-px">
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-2 p-0 text-sm font-semibold">{t("quickStart.layout")}</legend>
          <div className="grid grid-cols-2 gap-2">
            <ChoiceCard
              name="quick-start-layout"
              title={t("quickStart.layout.pages")}
              description={t("quickStart.layout.pagesHint")}
              checked={!answers.onePage}
              onChoose={() => onChange({ onePage: false })}
            />
            <ChoiceCard
              name="quick-start-layout"
              title={t("quickStart.layout.onePage")}
              description={t("quickStart.layout.onePageHint")}
              checked={answers.onePage}
              onChoose={() => onChange({ onePage: true })}
            />
          </div>
        </fieldset>
        <p className="m-0 text-sm text-muted-foreground">
          {t(answers.onePage ? onePageText : "quickStart.pagesText")}
        </p>
        <section className="flex flex-col gap-2">
          <h3 className="m-0 text-sm font-semibold">
            {template === undefined
              ? t("quickStart.blankTemplatePages")
              : t("quickStart.templatePages", { name: templateName(template.id) })}
          </h3>
          {template === undefined ? (
            <p className="m-0 text-sm text-muted-foreground">{t("quickStart.blankPages")}</p>
          ) : (
            template.pageList.map((page) => (
              <Check
                key={page.id}
                label={page.home ? t("quickStart.homePage", { title: page.title }) : page.title}
                checked={page.home || !answers.leaveOut.includes(page.id)}
                disabledReason={page.home ? reason("quickStart.homePage.stays") : undefined}
                onChange={(checked) => leaveOut(page.id, !checked)}
              />
            ))
          )}
        </section>
        <section className="flex flex-col gap-2">
          {answers.category === null ? (
            // empty state: a hint in the dialog's flow, not an empty list
            <p className="m-0 text-sm text-muted-foreground">{t("quickStart.noType")}</p>
          ) : (
            <>
              <h3 className="m-0 text-sm font-semibold">
                {t("quickStart.suggested", { type: t(`template.category.${answers.category}`) })}
              </h3>
              {offered.map((recipe) => (
                <Check
                  key={recipe.id}
                  label={recipeName(recipe.id, recipe.title)}
                  checked={answers.recipes.includes(recipe.id)}
                  onChange={(checked) => tick(recipe.id, checked)}
                />
              ))}
            </>
          )}
        </section>
      </div>
    </ScrollArea>
  );
}

/**
 * *Colours and details*: the brand colours (the theme's own, three other presets', the logo's or
 * one of the person's own), then the style brief when an AI app's brief gave one (AS-1, #2773), the
 * optional contact details (QS-6) and the web address, with a line on what search engines get
 * (SEO-9).
 */
function DetailsStep({
  answers,
  details,
  styleBrief,
  logo,
  hex,
  read,
  onColours,
  onLogo,
  onHex,
}: {
  readonly answers: QuickStartAnswers;
  readonly details: FormState<DetailsValues, BusinessDetails>;
  /** The style brief's form, when an AI app's brief gave one. */
  readonly styleBrief?: FormState<StyleBriefValues, unknown>;
  readonly logo: readonly ImageColour[] | null;
  readonly hex: string;
  readonly read: (url: string) => Promise<ArrayLike<number>>;
  readonly onColours: (colours: QuickStartColours) => void;
  readonly onLogo: (colours: readonly ImageColour[]) => void;
  readonly onHex: (hex: string) => void;
}) {
  const coloursId = useId();
  const choiceName = useId();
  const file = useRef<HTMLInputElement>(null);
  const briefField = useRef<HTMLDivElement>(null);
  // After a Create that was stopped, each form focuses its own first problem a frame later (`Form`),
  // the details last. The style brief is above them, so when it has one, it has the focus back.
  const { attempts } = details;
  useEffect(() => {
    if (attempts === 0) return undefined;
    const frame = requestAnimationFrame(() =>
      briefField.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [attempts]);
  const [problem, setProblem] = useState<string>();
  const options: readonly { readonly colours: QuickStartColours; readonly label: string }[] = [
    { colours: { kind: "theme" }, label: t("quickStart.colours.theme") },
    ...palettesFor(answers.theme).map((preset) => ({
      colours: { kind: "palette", preset } as const,
      label: presetName(preset),
    })),
    ...(logo === null
      ? []
      : [
          {
            colours: { kind: "logo", colours: logo } as const,
            label: t("quickStart.colours.logoChosen"),
          },
        ]),
  ];

  // Read here, from a copy the browser holds; nothing is sent anywhere or kept (PG-2).
  const readLogo = async (event: ChangeEvent<HTMLInputElement>) => {
    const picture = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (picture === undefined) return;
    const url = URL.createObjectURL(picture);
    const colours = await read(url).then(
      (pixels) => imageColours(pixels),
      () => null,
    );
    URL.revokeObjectURL(url);
    if (colours === null || colours.length === 0) {
      setProblem(
        t(colours === null ? "quickStart.colours.unreadable" : "quickStart.colours.noColours"),
      );
      return;
    }
    setProblem(undefined);
    onLogo(colours);
  };

  return (
    <div className="flex min-h-0 flex-1 gap-4">
      <fieldset aria-labelledby={coloursId} className="m-0 flex w-60 shrink-0 flex-col gap-1 p-0">
        <span id={coloursId} className="text-xs text-muted-foreground">
          {t("quickStart.colours")}
        </span>
        {options.map((option) => (
          <ColoursOption
            key={option.label}
            name={choiceName}
            label={option.label}
            answers={answers}
            colours={option.colours}
            onChoose={() => onColours(option.colours)}
          />
        ))}
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">
            <ColoursOption
              name={choiceName}
              label={t("quickStart.colours.colour")}
              answers={answers}
              colours={{ kind: "colour", hex }}
              onChoose={() => onHex(hex)}
            />
          </div>
          <ColourPicker aria-label={t("quickStart.colours.colour")} value={hex} onChoose={onHex} />
        </div>
        <Button
          type="button"
          variant="outline"
          className="mt-1 justify-start"
          onClick={() => file.current?.click()}
        >
          <ImageIcon />
          {t("quickStart.colours.logo")}
        </Button>
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          tabIndex={-1}
          onChange={(event) => void readLogo(event)}
        />
        <p className="m-0 text-xs text-muted-foreground">{t("quickStart.colours.logoHint")}</p>
        {problem === undefined ? null : (
          <p role="alert" className="m-0 text-xs text-destructive-text">
            {problem}
          </p>
        )}
      </fieldset>
      <ScrollArea type="auto" className="min-h-0 flex-1 rounded-md border border-border bg-panel">
        <div className="flex flex-col gap-3 p-3">
          {styleBrief === undefined ? null : (
            <div ref={briefField}>
              <Form form={styleBrief} />
            </div>
          )}
          <div className="flex flex-col gap-1">
            <h3 className="m-0 text-sm font-semibold">{t("quickStart.details")}</h3>
            <p className="m-0 text-xs text-muted-foreground">{t("quickStart.detailsText")}</p>
          </div>
          <Form form={details} />
          <p className="m-0 text-xs text-muted-foreground">{t("quickStart.searchNote")}</p>
        </div>
      </ScrollArea>
    </div>
  );
}

/** The colours a choice of colours shows: the theme's brand colours, Brand first. */
const BRAND_ROLES = ["primary", "secondary", "accent"] as const;

/** The brand colours to choose: a radio with the colours they give the theme, Brand first. */
function ColoursOption({
  name,
  label,
  answers,
  colours,
  onChoose,
}: {
  readonly name: string;
  readonly label: string;
  readonly answers: QuickStartAnswers;
  readonly colours: QuickStartColours;
  readonly onChoose: () => void;
}) {
  const { colors } = themeOf({ ...answers, colours });
  return (
    <label
      className={cn(
        "flex min-w-0 cursor-pointer items-center gap-2 rounded-sm border border-transparent px-2 py-1.5 text-sm",
        "hover:bg-hover has-[:checked]:border-selected-edge has-[:checked]:bg-accent has-[:checked]:text-accent-foreground",
        "has-[:focus-visible]:focus-ring",
      )}
    >
      <input
        type="radio"
        name={name}
        checked={answers.colours.kind === colours.kind && sameChoice(answers.colours, colours)}
        onChange={onChoose}
        className="sr-only"
      />
      <ThemeSwatches colors={colors} roles={BRAND_ROLES} />
      <span className="truncate">{label}</span>
    </label>
  );
}

/** Whether two choices of colours are the same choice: a palette's by its preset. */
const sameChoice = (one: QuickStartColours, other: QuickStartColours) =>
  one.kind !== "palette" || other.kind !== "palette" || one.preset === other.preset;
