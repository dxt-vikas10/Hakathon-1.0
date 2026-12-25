import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import AuthGate from './auth/AuthGate';
import App from './App';
import './styles.css';

// Only the explicitly built public preview uses synthetic, unauthenticated data.
const publicPreview = import.meta.env.VITE_PUBLIC_PREVIEW === 'true';
createRoot(document.getElementById('root')!).render(
  <StrictMode>{publicPreview
    ? <App user={{id:'preview',username:'preview',name:'Public demo',role:'operator'}} onLogout={()=>{}} logoutBusy={false}/>
    : <AuthGate/>}</StrictMode>
);
