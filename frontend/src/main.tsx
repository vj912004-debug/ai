import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initEmbedBridge } from '@/lib/embed';
import { initSupabaseAuth } from '@/lib/supabase';
import './index.css';

initEmbedBridge();
initSupabaseAuth();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
