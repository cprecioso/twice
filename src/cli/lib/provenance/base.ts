import type { Parser } from "@optique/core";

export const defineProvenanceProviderFactory = <P extends Parser>(
  factory: ProvenanceProviderFactory<P>,
) => factory;

export interface ProvenanceProviderFactory<P extends Parser> {
  enable(): boolean;
  make(): ProvenanceProvider;
}

export interface ProvenanceProvider {
  generateProvenance(subject: {
    name: string;
    sha256: string;
  }): Promise<Uint8Array>;
}
