/**
 * Services the window's and the editor's areas share (#984, E1, #2006): what one area provides,
 * such as Publish's record of the last publish, and others use, without a field on a context for
 * each. A service is named by a token, defined in editor/ so that any area can import it, and typed
 * by its value.
 */
export type Service<T> = {
  readonly id: string;
  /** Never set: carries `T`, so `use` returns the value's own type. */
  readonly value?: () => T;
};

/** A service's token: `defineService<StoreApi<number>>("publishedYear")`. */
export function defineService<T>(id: string): Service<T> {
  return { id };
}

/** How an area reaches the services it lists in its `uses` (and those it provides). */
export type ServiceUse = {
  use<T>(service: Service<T>): T;
};

/** A service an area provides: made once, before any area registers. */
export type Provision<Context> = {
  readonly service: Service<unknown>;
  readonly make: (ctx: Context) => unknown;
};

/**
 * Provides `service`, made by `make` from the window's context: its basics, and through `use` the
 * services the providing area uses.
 */
export function provide<T, Context>(
  service: Service<T>,
  make: (ctx: Context) => T,
): Provision<Context> {
  return { service, make };
}

/** What an area says of the services: those it provides and those it uses. */
export type ServiceNeeds<Context> = {
  readonly id: string;
  readonly provides?: readonly Provision<Context>[];
  readonly uses?: readonly Service<unknown>[];
};

/**
 * Checks what `areas` provide and use: every service used has a provider, and none has two. Throws
 * naming the first that doesn't, so the composition root's unit test fails rather than the window.
 */
export function checkServices<Context>(areas: readonly ServiceNeeds<Context>[]): void {
  const providers = new Map<string, string>();
  for (const area of areas) {
    for (const { service } of area.provides ?? []) {
      const other = providers.get(service.id);
      if (other !== undefined) {
        throw new Error(`"${service.id}" is provided by both ${other} and ${area.id}`);
      }
      providers.set(service.id, area.id);
    }
  }
  requireProvided(areas, (id) => providers.has(id));
}

/** Throws, naming the first, on a service one of `areas` uses that `provided` says none gives. */
function requireProvided<Context>(
  areas: readonly ServiceNeeds<Context>[],
  provided: (id: string) => boolean,
): void {
  for (const area of areas) {
    for (const service of area.uses ?? []) {
      if (!provided(service.id)) {
        throw new Error(`${area.id} uses "${service.id}", which no area provides`);
      }
    }
  }
}

/**
 * The services made for the window, and how each area reaches them: the services it lists in its
 * `uses` or `provides`, and no other. App and Editor list theirs as an area does, so a provider
 * gone fails the composition root's check rather than the window.
 */
export type Services<Base> = {
  readonly forArea: (area: ServiceNeeds<Base>) => ServiceUse["use"];
  /**
   * Throws, naming the first, on a service one of `areas` uses that the set doesn't hold, or one
   * it provides that the set wasn't made with: so a list connected with the set fails before any
   * of its areas registers, not partway, leaving some registered.
   */
  readonly check: (areas: readonly ServiceNeeds<Base>[]) => void;
};

/**
 * Makes every service `areas` provide, once each, a service another uses first, from `base` (#984,
 * #2006): the window's context, so the window's areas and the editor's share one set, made before
 * either list registers. Throws when {@link checkServices} does, and on providers that use each
 * other in a cycle. Making a service has no side effect: an area subscribes when it registers.
 *
 * The set lives as long as the window's renderer, and so for one open site: opening another site
 * starts the window over (`start/open-site.ts`'s `restart`, a reload). A switch to another site in
 * the same renderer would need the set made again, keyed on the session, or a service would carry
 * the first site's state into the second.
 */
export function createServices<Base extends ServiceUse>(
  areas: readonly ServiceNeeds<Base>[],
  base: Omit<Base, keyof ServiceUse>,
): Services<Base> {
  checkServices(areas);
  const provisions = new Map<string, Provision<Base> & { readonly area: ServiceNeeds<Base> }>();
  for (const area of areas) {
    for (const provision of area.provides ?? []) {
      provisions.set(provision.service.id, { ...provision, area });
    }
  }
  const made = new Map<string, unknown>();
  const making: string[] = [];
  const serviceValue = (id: string): unknown => {
    if (made.has(id)) return made.get(id);
    const provision = provisions.get(id);
    if (provision === undefined) throw new Error(`No area provides "${id}"`);
    if (making.includes(id)) {
      throw new Error(`Services use each other in a cycle: ${[...making, id].join(" → ")}`);
    }
    making.push(id);
    const value = provision.make({ ...base, use: forArea(provision.area) } as Base);
    making.pop();
    made.set(id, value);
    return value;
  };
  const forArea = (area: ServiceNeeds<Base>): ServiceUse["use"] => {
    const listed = new Set(
      [...(area.uses ?? []), ...(area.provides ?? []).map(({ service }) => service)].map(
        (service) => service.id,
      ),
    );
    return <T>(service: Service<T>): T => {
      if (!listed.has(service.id)) {
        throw new Error(`${area.id} uses "${service.id}" without listing it in its uses`);
      }
      return serviceValue(service.id) as T;
    };
  };
  for (const id of provisions.keys()) serviceValue(id);
  const check = (listed: readonly ServiceNeeds<Base>[]): void => {
    requireProvided(listed, (id) => provisions.has(id));
    for (const area of listed) {
      for (const { service } of area.provides ?? []) {
        if (provisions.get(service.id)?.area !== area) {
          throw new Error(
            `${area.id} provides "${service.id}", but the services weren't made with it`,
          );
        }
      }
    }
  };
  return { forArea, check };
}
