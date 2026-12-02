import { useProfile } from '@/entities/profile'
import { ClearDataButton } from '@/features/clear-data'
import { ResumeCard } from '@/features/edit-resume'
import { PreferencesForm } from '@/features/edit-preferences'
import { SearchRulesForm } from '@/features/edit-search-rules'
import { useI18n } from '@/shared/i18n'
import { InterestAreasCard } from '@/widgets/interest-areas'

export function ProfilePage() {
  const { t } = useI18n()
  const profile = useProfile()

  if (!profile) return <div className="section">{t('profile.loading')}</div>

  return (
    <div className="section">
      <h2>{t('profile.title')}</h2>

      <ResumeCard resume={profile.resume} />
      {/* Keyed by the saved values: a clear (here or from another window) resets the form to them. */}
      <PreferencesForm key={JSON.stringify(profile.preferences)} saved={profile.preferences} />
      <SearchRulesForm key={JSON.stringify(profile.criteria)} saved={profile.criteria} />
      <InterestAreasCard />

      {/* Stage 3.9: each part is cleared on its own, after a confirmation. */}
      <div className="card">
        <h3>{t('data.profileTitle')}</h3>
        <p className="muted small">{t('data.profileHint')}</p>
        <div className="toolbar">
          <ClearDataButton part="resume" />
          <ClearDataButton part="wishes" />
          <ClearDataButton part="rules" />
        </div>
      </div>
    </div>
  )
}
