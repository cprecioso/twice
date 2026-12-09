import { message } from "@optique/core";
import { CliError } from "../../error";
import github from "./providers/github";

export const ALL_PROVIDERS = { github };

export type ProviderId = keyof typeof ALL_PROVIDERS;
export const providerIds = Object.keys(ALL_PROVIDERS) as readonly ProviderId[];

export const getProviderFactory = (id: ProviderId) => {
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
