import { useProfile } from '@/entities/profile'
import { ResumeCard } from '@/features/edit-resume'
import { PreferencesForm } from '@/features/edit-preferences'
import { SearchRulesForm } from '@/features/edit-search-rules'
import { useI18n } from '@/shared/i18n'

export function ProfilePage() {
  const { t } = useI18n()
  const profile = useProfile()

  if (!profile) return <div className="section">{t('profile.loading')}</div>

  return (
    <div className="section">
      <h2>{t('profile.title')}</h2>

      <ResumeCard resume={profile.resume} />
      <PreferencesForm saved={profile.preferences} />
      <SearchRulesForm saved={profile.criteria} />
    </div>
  )
}
