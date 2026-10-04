export interface RepresentativeCorpusFixtureEvidence {
  readonly fixtureId: string;
  readonly sourceFileId: string;
  readonly sourceModifiedTime: string;
  readonly fixtureSha256: string;
  readonly byteLength: number;
  readonly messageCount: number;
}

export interface RepresentativeCorpusValidation {
  readonly schemaVersion: 1;
  readonly task: "T051";
  readonly sourceCorpusRootFolderId: string;
  readonly sourceMutationPerformed: false;
  readonly fixtureCount: number;
  readonly fixtures:
    readonly RepresentativeCorpusFixtureEvidence[];
}

export function validateRepresentativeCorpus(
  rootDirectory?: string,
): Promise<RepresentativeCorpusValidation>;
