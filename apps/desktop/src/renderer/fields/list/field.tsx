import { type FieldRenderer, type FieldRendererProps, ListField } from "@webforge/editor-ui";
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import type { FieldRendererContext } from "../field-context.js";

/**
 * The Edit panel's lists (F-ED-6): the package's own, which opens the row of the item asked for
 * (#2942), now if the list is shown, or once the panel has brought it into view (`reveal`). Asked for
 * after its element is selected, so it's taken only as this draws that element's list.
 */
export const listField = ({
  session,
  itemToShow,
}: Pick<FieldRendererContext, "session" | "itemToShow">): FieldRenderer<"list"> =>
  function SessionListField(props: FieldRendererProps<"list">) {
    const { name } = props;
    const wanted = useStore(itemToShow, ({ item }) => item);
    const [shown, setShown] = useState<{ readonly id: string }>();
    useEffect(() => {
      if (wanted === undefined || wanted.list !== name) return;
      if (wanted.nodeId !== session.ui.getState().nodeId) return;
      itemToShow.setState({ item: undefined });
      setShown({ id: wanted.id });
    }, [wanted, name]);
    return <ListField {...props} shown={shown} />;
  };
