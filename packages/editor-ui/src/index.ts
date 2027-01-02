// Editor UI: the editor's theme tokens and compact shadcn/ui components (UI1). The theme's CSS is
// imported separately as "@webforge/editor-ui/theme.css".

export { BoxPxInput } from "./components/edit/box-px-input.js";
export { ClassesInput } from "./components/edit/classes-input.js";
export { EditPanel, hasBuiltInRenderer } from "./components/edit/edit-panel.js";
export type {
  EditPanelField,
  FieldSource,
  GroupAction,
  OptionGroup,
} from "./components/edit/edit-panel-types.js";
export {
  type EditorLevel,
  EditorLevelProvider,
  useEditorLevel,
} from "./components/edit/editor-level.js";
export { FieldRenderersProvider } from "./components/edit/field-context.js";
export { optionGroupKey } from "./components/edit/field-list.js";
export type {
  /** @public: docs/ui-rules.md, "Every control can be found, reached and understood" */
  FieldAvailability,
  FieldKind,
  FieldRenderer,
  FieldRendererProps,
  FieldRenderers,
  FieldSpec,
  ItemFieldKind,
  ListChange,
  ListItem,
} from "./components/edit/field-spec.js";
export { fieldOff } from "./components/edit/field-spec.js";
export { HelpAmong } from "./components/edit/help-among.js";
export { ListField, moveReasons } from "./components/edit/list-field.js";
export { PasswordInput } from "./components/edit/password-input.js";
export {
  SwatchField,
  type SwatchOption,
} from "./components/edit/swatch-field.js";
export { useDraft } from "./components/edit/use-draft.js";
export {
  combineForms,
  type FormPart,
  formPart,
} from "./components/form/combine-forms.js";
export {
  Check,
  ErrorText,
  Field,
  optionalLabel,
  TextInput,
} from "./components/form/form.js";
export {
  FormDialog,
  FormPane,
  type FormSaveReturn,
} from "./components/form/form-dialog.js";
export { Form } from "./components/form/form-engine.js";
export { MultiChoiceField } from "./components/form/form-fields.js";
export type {
  FormActions,
  FormField,
  FormIssue,
  FormSchema,
  FormSpec,
  FormValues,
} from "./components/form/form-spec.js";
export {
  checkForm,
  type FormState,
  optionalAsSaid,
  useForm,
} from "./components/form/use-form.js";
export {
  type MenuDialogHandlers,
  useMenuDialog,
} from "./components/form/use-menu-dialog.js";
export {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./components/ui/alert-dialog.js";
export { BusyButton } from "./components/ui/busy-button.js";
export { Button, type ButtonProps, buttonVariants } from "./components/ui/button.js";
export { Checkbox } from "./components/ui/checkbox.js";
export { ChoiceCard, submitOnEnter } from "./components/ui/choice-card.js";
export { ColourPicker } from "./components/ui/colour-picker.js";
export {
  Command,
  CommandEmpty,
  CommandFallback,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
  filterForgiving,
} from "./components/ui/command.js";
export { ConfirmDialog, type ConfirmDialogProps } from "./components/ui/confirm-dialog.js";
export { CopyButton } from "./components/ui/copy-button.js";
export { CutText } from "./components/ui/cut-text.js";
export {
  Dialog,
  DialogCancel,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  dialogHasChanges,
  UnsavedChanges,
  /** @public: docs/extending.md, "A dialog's buttons" */
  useAskBeforeDiscarding,
  useUnsavedChanges,
} from "./components/ui/dialog.js";
export {
  /** @public: docs/ui-rules.md, "Every control can be found, reached and understood" */
  DisabledReason,
  LabelWithReason,
  type MenuItemAvailability,
  reasonRow,
  reasonsShown,
  tipWithReason,
} from "./components/ui/disabled-reason.js";
export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu.js";
export {
  EmptyState,
  LiveEmptyState,
} from "./components/ui/empty-state.js";
export {
  ErrorBoundary,
  ErrorFallback,
} from "./components/ui/error-boundary.js";
export { describedBy, editableBoxClass, fieldControlClass } from "./components/ui/field-control.js";
export { clipFileName, FileName } from "./components/ui/file-name.js";
export { HoverCard, HoverCardContent, HoverCardTrigger } from "./components/ui/hover-card.js";
export { Input } from "./components/ui/input.js";
export {
  LOADING_DELAY_MS,
  Loading,
  /** @public: docs/extending.md, "Work under way" */
  useShownAfterDelay,
} from "./components/ui/loading.js";
export { MenuClearance, useMenuClearance } from "./components/ui/menu-clearance.js";
export { focusMovedAway } from "./components/ui/menu-closing.js";
export {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
} from "./components/ui/menubar.js";
export { Message } from "./components/ui/message.js";
export { Picker, type PickerItem } from "./components/ui/picker.js";
export type { ScreenBox } from "./components/ui/place-card.js";
export { POPOVER_EDGE_ROOM, PointPopover } from "./components/ui/point-popover.js";
export {
  ResizableHandle,
  type ResizableLayout,
  ResizablePanel,
  ResizablePanelGroup,
  type ResizablePanelGroupHandle,
  type ResizablePanelHandle,
} from "./components/ui/resizable.js";
export {
  /** @public: docs/extending.md, "Strings" */
  RoomFor,
} from "./components/ui/room-for.js";
export {
  type MenuPoint,
  MenuPointTrigger,
  menuPointOf,
  menuPointWithin,
  PointMenu,
  QUIET_CONTROL_CLASSES,
  RowActions,
  type RowMenu,
  useRowMenus,
} from "./components/ui/row-actions.js";
export { ScrollArea } from "./components/ui/scroll-area.js";
export { Select } from "./components/ui/select.js";
export {
  QUIET_ACTION_TOAST,
  Toaster,
  toast,
  UNTIL_CLOSED,
  whenOffToasts,
} from "./components/ui/sonner.js";
export { Swatch } from "./components/ui/swatch.js";
export { Tabs, TabsContent, TabsList, TabsTrigger } from "./components/ui/tabs.js";
export { Textarea } from "./components/ui/textarea.js";
export { ToggleGroup, ToggleGroupItem } from "./components/ui/toggle-group.js";
export {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  WithTooltip,
} from "./components/ui/tooltip.js";
export { TourCard } from "./components/ui/tour-card.js";
export { useOpeningKey } from "./components/ui/use-opening-key.js";
export { cn } from "./lib/cn.js";
export { moveFocusNextFrame, watchMovingKeys } from "./lib/moved-by-key.js";
export { FIELD_SELECT_CHROME_PX } from "./lib/select-chrome.js";
export {
  isSelectTextCut,
  useSelectTextFit,
} from "./lib/select-text-fit.js";
export {
  formatShortcut,
  isMac,
  parseShortcut,
  withKeys,
} from "./lib/shortcuts.js";
export { finishTyping } from "./lib/typing.js";
