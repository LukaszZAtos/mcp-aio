import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './App'
import { bootstrap, I18nProvider } from './i18n'
import './styles.css'

bootstrap().then((initial) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <I18nProvider initial={initial}>
        <App />
      </I18nProvider>
    </StrictMode>,
  )
})
