# @webforge/component

The module a site's own component imports ([ADR 0028](../../docs/adr/0028-custom-components.md)): how it says what it is and draws itself.

## Public API

- `@webforge/component`: `defineCustomComponent`, `RichText`, `Picture` and `Link`, for components. Their types, and how to write a component, are in [`src/contract.d.ts`](src/contract.d.ts), written by hand.
- `@webforge/component/contract.d.ts`: that file, to import as text (`?raw`) for the code view's type check and for what an AI app is told.
- `@webforge/component/host`: `readComponent(exported)`, which gives a component's descriptor and a way to draw it. For the hidden view only, never given to a component.

## What a component is never given

Rich text, a picture and a link need the site's files or pages, so a component gets only a value to place with its helper. The helper draws a place that names the field (`src/placed.tsx`), and `filledDrawing` in `@webforge/site-components` puts the value in after the draw, on the canvas and in a build.

## Webforge's scripts

A component can't bring a script, nor write the attributes one of Webforge's reads (#2164). A helper asks for one instead (`<Picture enlarge>`, `<Carousel>` with its `<Slide>`s, `<Tabs>` with its `<Tab>`s): it draws `data-wf-behaviour`, and Webforge writes the markup the script reads after the draw. ADR 0028's amendment of 29 Dec 2026 says which are offered.

## Boundaries

- It imports nothing but React (`component-only-react`), as it runs beside a component's own code. Its tests may also take the model, the catalogue's data and the compiler.
- Nothing else imports it (`component-only-in-its-view`), so it never reaches the editor's page. The types as text may be read anywhere.
- What a component says of itself is checked by `definedDescriptorSchema` in `@webforge/site-components/catalogue-data`, in main, as the view has run someone else's code.

## Changing the contract

A component stores the number of the contract it was written for (`COMPONENT_CONTRACT`, in `@webforge/model`). Any change to what is offered makes a new number, additions included. Version 1 is closed since C7 ([#2165](https://github.com/nexustech/webforge/issues/2165)), which lets people add components, so any change now makes version 2. ADR 0028's amendment on the contract says what a number promises.

`contract.test.tsx` holds the types, the code, the check and the number to each other.
