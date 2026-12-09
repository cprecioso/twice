import { choice, flag, map, option, or, type InferValue } from "@optique/core";
import { message } from "@optique/core/message";
import {
  getFirstEnabledProvider,
  getProviderFactory,
  providerIds,
} from "./providers";

export const provenanceOption = or(
  option("--provenance", choice(providerIds, { metavar: "PROVIDER" }), {
    description: message`The provenance provider to use. By default, it's disabled locally, and enabled if a supported platform is detected.`,
  }),
  map(
    flag("--no-provenance", {
      description: message`Always disable provenance.`,
    }),
    () => false as const,
  ),
).withDefault(() => getFirstEnabledProvider() ?? (false as const));

export type Provenance = InferValue<typeof provenanceOption>;

export const getProvider = (name: Provenance) => {
  if (name === false) return null;
  const factory = getProviderFactory(name);
  return factory.make();
};
