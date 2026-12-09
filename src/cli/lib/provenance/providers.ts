import { message } from "@optique/core";
import { mapKeys } from "es-toolkit";
import * as path from "node:path";
import { CliError } from "../../error";
import type { ProvenanceProviderFactory } from "./base";

export const ALL_PROVIDERS = mapKeys(
  import.meta.glob<ProvenanceProviderFactory<any>>("./*", {
    eager: true,
    import: "default",
    base: "./providers/",
  }),
  (_, key) => path.basename(key, path.extname(key)),
);

export const providerIds: readonly string[] = Object.keys(ALL_PROVIDERS);

export const getProviderFactory = (id: string) => {
  const providerFactory = ALL_PROVIDERS[id];
  if (!providerFactory)
    throw new CliError(message`Provider with id ${id} not found`);
  return providerFactory;
};

export const getFirstEnabledProvider = () => {
  return providerIds.find((id) => {
    const provider = getProviderFactory(id);
    return provider.enable();
  });
};
