/**
 * What the check of a site's own component finds (C8, #2166), by the problem's code: for whoever
 * puts the code right, a person or an AI. So each says what's wrong and what to write instead, and
 * may name a tag or a word of the code itself.
 */
export const componentCheck = {
  "componentCheck.too-long": "The code is too long. Keep it to {max} characters at most.",
  "componentCheck.syntax":
    "The code can't be read here. Check this line and the one above it for something missing or left over.",
  "componentCheck.namespace":
    "A namespace can't be used here. Use functions and constants of the code's own instead.",
  "componentCheck.too-complex":
    "The code can't be read, as too much is nested inside something else. Split it into smaller functions.",
  "componentCheck.too-large":
    "The code can't be used, as it grows too long once it's made ready to run. Split up its longest parts, or make them shorter.",
  "componentCheck.tags":
    "“{name}” doesn't close the last tag still open. Close that one first, or remove this one.",
  // words: the module's name, as the code writes it.
  "componentCheck.import":
    "The code uses “{name}”, which isn't available here. Use only React and @webforge/component.",
  // words: the module's name, as the code writes it.
  "componentCheck.dynamic-import":
    "The code can't load anything as it runs. Use import lines at the top instead, from React and @webforge/component only.",
  "componentCheck.require":
    "The names require, exports and module.exports can't be used here. Use import and export instead.",
  "componentCheck.runs-text":
    "Text can't be run as code here, with eval, Function or a constructor. Write what it does as code instead, or use a function.",
  // words: the module's name, as the code writes it.
  "componentCheck.no-such-name":
    "@webforge/component has nothing called “{name}”, so it can't be used. Check its spelling, or write that part in the code.",
  "componentCheck.network":
    "“{name}” can't be used here, as the code can't reach the internet or open another page. Add a field for what it needs, or write that in the code.",
  "componentCheck.address":
    "“{name}” is a web address in the code, which can't be used there. For a link or an image, add a field the person can fill in.",
  "componentCheck.address-in-text":
    "“{name}” is a web address in the code, so nobody can change it. For a link or an image, add a field the person can fill in.",
  // words: the module's name, as the code writes it.
  "componentCheck.script":
    "A script tag can't be used here. Use Carousel or Tabs from @webforge/component, or a details tag, for what moves or opens.",
  // words: the module's name, as the code writes it.
  "componentCheck.handler":
    "“{name}” never runs on the finished website, so it won't do anything. Use Carousel or Tabs from @webforge/component, a details tag or hover: classes instead.",
  "componentCheck.timeout":
    "The code takes too long, so it can't be used. Look for a loop that never ends.",
  "componentCheck.memory":
    "The code uses too much memory, so it can't be used. Look for a list or a text that never stops growing.",
  "componentCheck.crash":
    "The code stopped the page it runs on, so it can't be used. Remove anything that closes or changes the page itself.",
  "componentCheck.threw":
    "The code stopped with an error as it ran, so it can't be used. Fix what the error names.",
  "componentCheck.not-a-component":
    "The code's default export isn't made with defineCustomComponent, or has no render function. Use export default defineCustomComponent, and give it both.",
  "componentCheck.definition":
    "Something given to defineCustomComponent can't be kept, such as a value that holds itself. Use only text, numbers, true or false, lists and objects.",
  "componentCheck.definition.extra":
    "“{name}” isn't something defineCustomComponent takes. Use only label, place, category, fields, defaults and render.",
  "componentCheck.part-missing":
    "“{name}” is missing from what defineCustomComponent is given. Add it.",
  "componentCheck.part-missing.field":
    "The field “{field}” needs “{name}”, and it's missing. Add it.",
  "componentCheck.part-wrong":
    "“{name}” can't be what it's set to. Give it an object, with each field by its name.",
  // words: the module's name, as the code writes it.
  "componentCheck.part-wrong.field":
    "“{name}” can't be what it's set to in the field “{field}”. Check how @webforge/component has it written.",
  "componentCheck.label":
    "The label is missing or can't be used. Give it a name of {max} characters at most.",
  "componentCheck.place": "The place isn't one there is. Use “section” or “element”.",
  "componentCheck.category":
    "The category can't be used. Give it {max} characters at most, or leave it out.",
  "componentCheck.own-name":
    "“{name}” is a name {appName} uses itself. Give the field another name.",
  "componentCheck.own-name.such-as":
    "“{name}” is a name {appName} uses itself. Give the field another name, such as “{other}”.",
  "componentCheck.field-name":
    "“{name}” can't be a field's name. Use letters and digits only, starting with a small letter, {max} at most.",
  "componentCheck.field-kind":
    "The field “{field}” isn't of a kind that can be used there. Use one of these: {kinds}.",
  "componentCheck.field-option":
    "“{name}” isn't something the field “{field}” takes. Check its spelling, or leave it out.",
  "componentCheck.choices":
    "The field “{field}” can't be chosen from: it has no choices, or two with the same value. Give each choice a value of its own.",
  "componentCheck.no-default":
    "The field “{field}” isn't given anything to start with. Add a value for it to the defaults.",
  "componentCheck.default-value":
    "The field “{field}” can't start with the value it's given. Use one of its choices, or a value of its kind.",
  "componentCheck.placed-default":
    "The field “{field}” can't start with a value, as it's an image or a link. Remove it from the defaults.",
  "componentCheck.stray-default":
    "The defaults have a value for “{field}”, which isn't a field. Remove it, or add the field.",
  "componentCheck.item-id":
    "Each item of “{field}” needs an id of its own, and one has none or another's. Give each one a different id, such as “1” or “2”.",
  "componentCheck.too-many-fields":
    "There are more fields than can be used. Keep them to {max} at most.",
  "componentCheck.fields-too-long":
    "The fields and what they start with can't be kept, as they're too long together. Make them shorter.",
  "componentCheck.drawing-too-long":
    "It draws more than {max} characters of HTML, so it can't be shown. Draw less, or draw only the first items of a long list.",
  "componentCheck.too-many-slides":
    "It has more slides, tabs or carousels than can be shown. Draw {max} of each at most, such as the first items of a long list.",
  "componentCheck.filled-too-long":
    "It's over {max} characters of HTML once its images and texts are in it, so it can't be shown. Use each of them fewer times.",
  "componentCheck.too-many-classes":
    "It uses too many different classes to be shown. Use {max} at most.",
  "componentCheck.loose-list-item":
    "A list item (li) isn't in a list, so none of this can be shown. Put it in a ul or an ol.",
  "componentCheck.loose-table-part":
    "A part of a table isn't in a table, so none of this can be shown. Put each row and cell in a table tag.",
  "componentCheck.loose-in-table":
    "Something is straight in a table and in none of its cells, so none of this can be shown. Put it in a td or a th.",
  "componentCheck.moves":
    "Some tags are in places a browser moves them out of, so none of this can be shown. Check what's inside each p, a and button tag.",
  // words: a helper's name, as the code writes it.
  "componentCheck.unknown-behaviour":
    "Carousel or Picture is set to something it can't do, so none of this can be shown. Use only the choices each one has.",
  "componentCheck.misplaced-part":
    "A part of a carousel or tabs is out of its place, so none of this can be shown. Put only Slide in Carousel and only Tab in Tabs, and don't put either in a link, a button or a carousel.",
  "componentCheck.empty":
    "Nothing shows when it's added to a page. Give its fields something to start with, or draw something that doesn't need them.",
  "componentCheck.taken-out":
    "“{name}” can't be used here, so it's left out of the website. Use something else for it, or remove it.",
  "componentCheck.form":
    "This has a form, which can't work here, so it's left out of the website. Use {appName}'s own Contact form or Form instead.",
  "componentCheck.class-written":
    "The class “{name}” is written in a way that can't be used here, so it's left out of the website. Write it more simply, or use other classes.",
  "componentCheck.class-loads":
    "The class “{name}” loads something from an address, so it's left out of the website. For an image, add a field the person can fill in.",
  "componentCheck.class-sign":
    "The class “{name}” has a curly bracket, a semicolon, a backslash or a comment in it, so it's left out of the website. Write it without, or use other classes.",
  "componentCheck.class-slash":
    "The class “{name}” has a / straight before a quotation mark, so it's left out of the website. Put a _ between them, which shows as a space, or write the / as text.",
  "componentCheck.class-function":
    "The class “{name}” uses theme() or --alpha(), so it's left out of the website. Use var(--color-primary) for a value of the theme, or bg-primary/50 for a see-through colour.",
  "componentCheck.class-at-rule":
    "The class “{name}” uses an at-rule that could change the rest of the page, so it's left out of the website. Use only @media, @supports, @container or @starting-style.",
  "componentCheck.class-page":
    "The class “{name}” could change the rest of the page, so it's left out of the website. Use one that styles only what it's on.",
  "componentCheck.class-round-parts":
    "The class “{name}” styles what's inside or after it, so it can't be used round a carousel or tabs. Put it on something inside a Slide or a Tab instead.",
  "componentCheck.class-arrow":
    "The class “{name}” could hide a carousel's arrow or make it too small to press, so it's left out of the website. Use one that changes its colour instead.",
  "componentCheck.dead-button":
    "A button has nothing to do, so it's left out of the website. Use Link with a link field for one that goes somewhere.",
  "componentCheck.background":
    "“{name}” gives a background colour with no text colour, so its text may be hard to read. Add “{other}”, which goes with it.",
  "componentCheck.background.any":
    "“{name}” gives a background colour with no text colour, so its text may be hard to read. Add a light text colour if it's dark, or a dark one if it's light.",
  "componentCheck.no-such-field":
    "The code uses “{name}”, but there's no field with that name. Check its spelling, or add the field.",
  "componentCheck.no-such-field.item":
    "The code uses “{name}” of an item of “{field}”, but its items have no field with that name. Check its spelling, or add the field.",
  "componentCheck.no-such-option":
    "“{field}” is given “{name}”, which it doesn't take, so that does nothing. Check its spelling, or remove it.",
  "componentCheck.option-needed": "“{field}” isn't given its “{name}”, which it needs. Add it.",
  "componentCheck.clock":
    "This uses today's date or time. Your website shows the ones from when it was made, and they don't change for a visitor. Use a field for a date or a year, and don't show whether it's open now or a countdown.",
  "componentCheck.effect":
    "“{name}” never runs on the finished website, so what it does won't happen there, and a visitor sees only what's shown at the start. Remove it if this works without it, or show everything from the start.",
  "componentCheck.type-choice":
    "The code compares “{field}” with “{name}”, which isn't one of its choices, so the two never match. Check its spelling, or add the choice.",
  "componentCheck.type-value":
    "“{field}” can't use what it's given for “{name}”. Use a value it takes.",
  "componentCheck.type-unknown": "Nothing here is called “{name}”. Check its spelling, or add it.",
  "componentCheck.type-other":
    "Something on this line doesn't fit how it's used, so it may not show as you expect.",
  "componentCheck.alsoOn.one": "{problem} It's also on line {lines}.",
  "componentCheck.alsoOn.other": "{problem} It's also on lines {lines}.",
  "componentCheck.mayAlsoBeOn.one": "{problem} It may also be on line {lines}.",
  "componentCheck.mayAlsoBeOn.other": "{problem} It may also be on lines {lines}.",
  "componentCheck.when": "{problem} {when}",
  "componentCheck.when.turned":
    "This happens once its images, links and texts are filled in, or its other settings are changed.",
  "componentCheck.when.emptied": "This happens once its lists and texts are empty.",
} as const;
