import { useI18n } from 'vue-i18n'

import { languageName } from '@/components/base/languages'
import { useSystemStore } from '@/stores/system'

/** `English` for `en` or `eng`: the name `LanguageChip` and the track labels show. */
export function useLanguageName(): (tag: string | null) => string {
  const { t } = useI18n()
  const system = useSystemStore()
  return (tag) => languageName(system.languages, tag, t('base.language.undetermined'))
}
