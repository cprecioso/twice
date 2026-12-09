export const defineProvenanceProviderFactory = (
  factory: ProvenanceProviderFactory,
) => factory;

export interface ProvenanceProviderFactory {
  enable(): boolean;
  make(): ProvenanceProvider;
}

export interface ProvenanceProvider {
  generateProvenance(subject: {
    name: string;
    sha256: string;
  }): Promise<Uint8Array>;
}
