import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./alert-dialog.js";
import { Button } from "./button.js";
import { Select } from "./select.js";

// A confirmation, an action with Cancel, is ConfirmDialog (Base/ConfirmDialog): these parts are for
// a question that is more than that.

const meta = {
  title: "Base/AlertDialog",
  component: AlertDialog,
} satisfies Meta<typeof AlertDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * A choice ConfirmDialog can't ask, as Theme Studio's colour in use asks it: a field of its own,
 * and a second answer that shows only while there is something to replace with.
 */
export const AChoice: Story = {
  render: () => (
    <AlertDialog defaultOpen>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “Brand blue”?</AlertDialogTitle>
          <AlertDialogDescription>
            It's used 3 times on your site. What should it become?
          </AlertDialogDescription>
        </AlertDialogHeader>
        <label className="flex items-center gap-2 text-sm">
          Another of your colours:
          <Select
            value="green"
            className="h-8 w-auto"
            onChange={() => undefined}
            options={[
              { value: "green", label: "Leaf green" },
              { value: "sand", label: "Sand" },
            ]}
          />
        </label>
        <AlertDialogFooter>
          <Button variant="outline">Keep Each as It Looks</Button>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button>Use That Colour</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  ),
};
