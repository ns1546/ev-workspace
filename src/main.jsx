import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import './index.css';
import { initThemeMode } from './utils/themeManager';
import App from './App.jsx';

initThemeMode();
import Login from './Login.jsx';
import AuthSplash from './components/ui/AuthSplash';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { GlobalStateProvider } from './contexts/GlobalStateContext';
import { NotificationProvider } from './contexts/NotificationContext';
import { ActivityProvider } from './contexts/ActivityContext';
import { SettingsProvider } from './contexts/SettingsContext';
import { ConfirmProvider } from './contexts/ConfirmContext';

const ProtectedRoute = ({ children }) => {
  const { currentUser, loading } = useAuth();
  if (loading) {
    return <AuthSplash message="Verifying secure session..." />;
  }
  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }
  return children;
};

const Root = () => {
  return (
    <SettingsProvider>
      <AuthProvider>
        <GlobalStateProvider>
          <NotificationProvider>
            <ConfirmProvider>
              <ActivityProvider>
                <BrowserRouter>
                  <Routes>
                    <Route path="/login" element={<Login />} />
                    <Route 
                      path="/*" 
                      element={
                        <ProtectedRoute>
                          <App />
                        </ProtectedRoute>
                      } 
                    />
                  </Routes>
                </BrowserRouter>
              </ActivityProvider>
            </ConfirmProvider>
          </NotificationProvider>
        </GlobalStateProvider>
      </AuthProvider>
    </SettingsProvider>
  );
};

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
