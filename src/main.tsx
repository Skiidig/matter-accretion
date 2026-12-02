import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter-tight/latin-500.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import './styles/tokens.css';
import './styles/accretion.css';
import { AccretionExperience } from './ui/AccretionExperience';

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <StrictMode>
      <AccretionExperience />
    </StrictMode>,
  );
}
