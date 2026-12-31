import '@fontsource/atkinson-hyperlegible/400.css'
import '@fontsource/atkinson-hyperlegible/700.css'
import '@fontsource/grandstander/600.css'
import '@fontsource/grandstander/800.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { start } from './director'
import './style.css'
import { App } from './ui/App'

void start()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
