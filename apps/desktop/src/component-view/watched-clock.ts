/** What of a window says what the date and the time are now. */
export type Clock = Pick<typeof globalThis, "Date" | "Intl"> & {
  /** Its methods, where the browser has it: Node 24 doesn't. */
  readonly Temporal?: { readonly Now: object } | undefined;
};

type Method = (this: unknown, ...given: unknown[]) => unknown;

/** Puts what `make` makes of `owner`'s method `name` in its place. */
function replaceMethod(owner: object, name: string, make: (method: Method) => Method): void {
  const method: unknown = Reflect.get(owner, name);
  if (typeof method !== "function") return;
  Object.defineProperty(owner, name, { value: make(method as Method) });
}

/**
 * Has `asked` called each time code in `scope` asks for the present date or time, for a component's
 * check (#3137): its website shows the ones from when it was made. Everything gives what it gave, and
 * a date that's given is asked nothing of: `new Date(item.date)`, `format(date)`.
 *
 * What it watches is every way there is in Electron 45. It isn't a boundary: another frame's `Date`
 * gets past, and then nothing is said.
 */
export function watchClock(scope: Clock, asked: () => void): void {
  const { Date: RealDate, Temporal } = scope;
  /** `method`, asking for the present if `asksWith` what it's given. */
  const watched =
    (asksWith: (given: readonly unknown[]) => boolean) =>
    (method: Method): Method =>
      function (...given) {
        if (asksWith(given)) asked();
        return Reflect.apply(method, this, given);
      };
  const always = watched(() => true);
  const withoutDate = watched(([date]) => date === undefined);

  replaceMethod(RealDate, "now", always);
  const Watched = new Proxy(RealDate, {
    construct(target, given, made) {
      if (given.length === 0) asked();
      return Reflect.construct(target, given, made);
    },
    // Called and not made, it ignores what it's given.
    apply(target, self, given) {
      asked();
      return Reflect.apply(target, self, given);
    },
  });
  Object.defineProperty(RealDate.prototype, "constructor", { value: Watched });
  Object.defineProperty(scope, "Date", { value: Watched });

  const { prototype } = scope.Intl.DateTimeFormat;
  replaceMethod(prototype, "formatToParts", withoutDate);
  // A getter, whose function goes with its own format.
  const format = Object.getOwnPropertyDescriptor(prototype, "format")?.get;
  if (format !== undefined) {
    Object.defineProperty(prototype, "format", {
      get(this: Intl.DateTimeFormat) {
        return withoutDate(Reflect.apply(format, this, []));
      },
    });
  }

  if (Temporal === undefined) return;
  for (const name of Object.getOwnPropertyNames(Temporal.Now)) {
    // Where the computer is, and not when.
    if (name !== "timeZoneId") replaceMethod(Temporal.Now, name, always);
  }
}
