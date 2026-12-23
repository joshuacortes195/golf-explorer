import { createRoot } from 'react-dom/client';
import '@fontsource-variable/instrument-sans';
import '@fontsource/instrument-serif';
import './ui/motion.css';
import './ui/kit.css';
import './app.css';
import { App } from './App.tsx';
import { loadSettings } from './game/store.ts';
import { installInteractions } from './ui/index.ts';

loadSettings();
installInteractions();
createRoot(document.getElementById('root')!).render(<App />);
