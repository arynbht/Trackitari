import { createContext, useContext, useState } from 'react';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(() => {
    const token = localStorage.getItem('invoiceos_token');
    const role = localStorage.getItem('invoiceos_role');
    return token ? { token, role } : null;
  });

  function login(token, role) {
    localStorage.setItem('invoiceos_token', token);
    localStorage.setItem('invoiceos_role', role);
    setAuth({ token, role });
  }

  function logout() {
    localStorage.removeItem('invoiceos_token');
    localStorage.removeItem('invoiceos_role');
    setAuth(null);
  }

  return (
    <AuthContext.Provider value={{ auth, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
