import { createApp } from 'vue'

import { boot } from '@/api/boot'
import App from '@/App.vue'
import { installBackButton } from '@/components/base/backButton'
import { installDialogFocus } from '@/components/base/dialogFocus'
import { installKeyboardFixes } from '@/components/base/keyboard'
import { installReducedMotionScrolling } from '@/components/base/motion'
import { installPressTint } from '@/components/base/pressTint'
import { installSelectKeys } from '@/components/base/selectKeys'
import { installSliderTouch } from '@/components/base/sliderTouch'
import { installStillPointerFilter } from '@/components/base/stillPointer'
import { initPhoneLayout } from '@/composables/usePhoneLayout'
import { initTheme } from '@/composables/useTheme'
import { createAppRouter } from '@/router'
import { installPlugins } from '@/setup'

// Bundled, not fetched: the app runs offline on a home server and inside the desktop shell.
import '@fontsource-variable/red-hat-text/index.css'
import '@fontsource-variable/red-hat-mono/index.css'
import '@/styles/main.css'

initTheme()
initPhoneLayout()
installKeyboardFixes()
installDialogFocus()
installSelectKeys()
installSliderTouch()
installPressTint()
installBackButton()
installReducedMotionScrolling()
installStillPointerFilter()
installPlugins(createApp(App), createAppRouter()).mount('#app')
void boot()
