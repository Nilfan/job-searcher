/**
 * Plan 9.3: "Import roles and stack". Roles and technologies the model finds in the ORIGINAL resume, offered for the
 * role search rules. Shared by main and renderer (no zod). Nothing is applied before the user confirms in the dialog;
 * then the picked items go into the page draft only, saved by the page's Save.
 */
export const MAX_IMPORT_ROLES = 10
export const MAX_IMPORT_STACK = 30
export const MAX_IMPORT_NAME_LENGTH = 80
export const MAX_IMPORT_QUOTE_LENGTH = 200

export interface ImportedRole {
  name: string
  /** A short verbatim fragment of the resume the item rests on (checked by the app). */
  quote: string
}

export interface ImportedTech extends ImportedRole {
  /** The resume shows it as part of the candidate's main production stack (not a one-off mention). */
  core: boolean
}

export interface RoleImport {
  roles: ImportedRole[]
  stack: ImportedTech[]
  /** Items dropped because their quote was not found in the resume. */
  dropped: number
}

/** Key to compare rule items: case, spacing and surrounding punctuation ignored. */
export const ruleItemKey = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}+#]+$/gu, '')
