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
    "“{name}” doesn't close the tag that was opened last. Close that one first, or remove this one.",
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
} as const;
