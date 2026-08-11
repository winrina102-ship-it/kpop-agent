import { CreativeStudioError } from "./errors.js";

export type CreativeLanguage = "zh" | "ko" | "en";

export interface TermLock {
  key: string;
  spellings: Readonly<Record<CreativeLanguage, string>>;
}

export interface LocalizationReviewInput {
  sourceCopy: string;
  localizedCopy: Readonly<Partial<Record<CreativeLanguage, string>>>;
  termLocks: readonly TermLock[];
}

export interface ApprovedLocalization {
  sourceCopy: string;
  localizedCopy: Readonly<Record<CreativeLanguage, string>>;
  lockedTermKeys: readonly string[];
}

const requiredLanguages: readonly CreativeLanguage[] = ["zh", "ko", "en"];

export const approveLocalization = (
  input: LocalizationReviewInput,
): ApprovedLocalization => {
  const suppliedLanguages = Object.keys(input.localizedCopy);
  if (
    input.sourceCopy.trim() === "" ||
    suppliedLanguages.length !== requiredLanguages.length ||
    !requiredLanguages.every(
      (language) => input.localizedCopy[language]?.trim() !== "",
    ) ||
    suppliedLanguages.some(
      (language) => !requiredLanguages.includes(language as CreativeLanguage),
    )
  ) {
    throw new CreativeStudioError(
      "LOCALIZATION_LANGUAGE_COVERAGE",
      "Localization must contain exactly non-empty zh, ko, and en copy",
    );
  }

  const localizedCopy = input.localizedCopy as Record<CreativeLanguage, string>;
  for (const termLock of input.termLocks) {
    for (const language of requiredLanguages) {
      const spelling = termLock.spellings[language];
      if (
        spelling.trim() === "" ||
        !localizedCopy[language].includes(spelling)
      ) {
        throw new CreativeStudioError(
          "LOCALIZATION_TERM_LOCK_VIOLATION",
          `Locked term ${termLock.key} is missing from ${language}`,
        );
      }
    }
  }

  return {
    sourceCopy: input.sourceCopy,
    localizedCopy: { ...localizedCopy },
    lockedTermKeys: input.termLocks.map(({ key }) => key),
  };
};
