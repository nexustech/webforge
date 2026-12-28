/** Whether a key types a character, rather than being a shortcut's or one with a name (Tab). */
export const typesCharacter = (event: {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}): boolean => event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
