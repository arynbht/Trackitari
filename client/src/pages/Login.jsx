import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Login failed');
      login(data.token, data.role);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-white dark:bg-[#191919]">
      <div className="w-full max-w-sm px-6">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-notion-text dark:text-[#e6e6e4]">InvoiceOS</h1>
          <p className="text-sm text-notion-secondary dark:text-[#888886] mt-1">Sign in to your workspace</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="Email"
            autoFocus
            className="w-full px-3 py-2 text-sm border border-notion-border dark:border-[#3a3a3a] rounded-lg bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] focus:outline-none focus:border-notion-accent"
          />
          <input
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="Password"
            className="w-full px-3 py-2 text-sm border border-notion-border dark:border-[#3a3a3a] rounded-lg bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] focus:outline-none focus:border-notion-accent"
          />
          {error && <p className="text-xs text-red-500">{error}</p>}
          <button type="submit" disabled={loading} className="w-full btn-primary py-2">
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="text-center text-xs text-notion-secondary dark:text-[#888886] mt-4">
          Don't have an account? <Link to="/register" className="text-notion-accent hover:underline">Create one</Link>
        </p>
      </div>
    </div>
  );
}
