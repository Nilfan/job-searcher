import { COMPANY_RATINGS } from '@contract/search/feedback'
import type { CompanyRecord } from '@contract/types'
import { setCompanyNote, setCompanyRating } from '@/entities/company'
import { useI18n, type MessageKey } from '@/shared/i18n'
import { NoteEditor, StarRating } from '@/shared/ui'

/** My interest in the company, 1–4 stars. A low rating never puts the company on the blacklist. */
export function CompanyRatingStars(props: { company: CompanyRecord; onResult(error: unknown): void }) {
  const { t } = useI18n()
  return (
    <StarRating
      value={props.company.rating}
      max={COMPANY_RATINGS.length}
      label={t('companyRating.label', { company: props.company.name })}
      labels={COMPANY_RATINGS.map((n) => t(`companyRating.${n}` as MessageKey))}
      clearLabel={t('rating.clear')}
      emptyLabel={t('rating.none')}
      onChange={(rating) => setCompanyRating(props.company.id, rating).then(() => props.onResult(null), props.onResult)}
    />
  )
}

/**
 * The 1–4 scale in words, the same labels the stars have. Plan 7.14: shown in the tooltip of the (i) next to
 * "My interest", so it is built of inline elements (one line each) that may sit inside a heading.
 */
export function CompanyRatingScale() {
  const { t } = useI18n()
  return (
    <span className="scale-lines">
      {COMPANY_RATINGS.map((n) => (
        <span key={n}>{t(`companyRating.${n}` as MessageKey)}</span>
      ))}
      <span>{t('companyRating.notBlacklist')}</span>
    </span>
  )
}

export function CompanyNoteEditor(props: { company: CompanyRecord; onResult(error: unknown): void }) {
  const { t } = useI18n()
  return (
    <NoteEditor
      value={props.company.note}
      label={t('companyRating.note')}
      placeholder={t('companyRating.notePlaceholder')}
      onSave={(note) =>
        setCompanyNote(props.company.id, note).then(
          () => props.onResult(null),
          (e: unknown) => {
            props.onResult(e)
            throw e
          }
        )
      }
    />
  )
}
