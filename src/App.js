import './App.css';
import * as React from 'react';
import { AuthProvider } from './Session/AuthContext';

import Console from './Components/Console';
import OAuthConsent, { isOAuthConsentPath } from './Components/OAuthConsent';

function App() {
  const pathname = typeof window !== 'undefined' && window.location ? window.location.pathname : '/';
  const isConsentRoute = isOAuthConsentPath(pathname);

  return (
    <AuthProvider>
      <div className="App">
        {isConsentRoute ? <OAuthConsent /> : <Console />}
      </div>
    </AuthProvider>
  );
}

export default App;
