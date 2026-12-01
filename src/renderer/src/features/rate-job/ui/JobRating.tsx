import { JOB_RATINGS } from '@contract/search/feedback'
import type { JobRow } from '@contract/types'
import { setJobNote, setJobRating } from '@/entities/job'
import { useI18n, type MessageKey } from '@/shared/i18n'
import { NoteEditor, StarRating } from '@/shared/ui'

/** My interest in this job, 1–5 stars. Not the model's opinion and not the application status. */
export function JobRatingStars(props: { job: JobRow; onResult(error: unknown): void }) {
  const { t } = useI18n()
  return (
    <StarRating
      value={props.job.rating}
      max={JOB_RATINGS.length}
      label={t('jobRating.label', { job: props.job.title })}
      labels={JOB_RATINGS.map((n) => t(`jobRating.${n}` as MessageKey))}
      clearLabel={t('rating.clear')}
      emptyLabel={t('rating.none')}
      onChange={(rating) => setJobRating(props.job.id, rating).then(() => props.onResult(null), props.onResult)}
    />
  )
}

/** Why I rated the job this way; used later to learn my preferences. */
export function JobNoteEditor(props: { job: JobRow; onResult(error: unknown): void }) {
  const { t } = useI18n()
  return (
    <NoteEditor
      value={props.job.note}
      label={t('jobRating.note')}
      placeholder={t('jobRating.notePlaceholder')}
      onSave={(note) =>
        setJobNote(props.job.id, note).then(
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
