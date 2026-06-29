import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function Register() {
  const [accountName, setAccountName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (password !== confirm) {
      setError('Passwords do not match');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, accountName }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed');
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
          <p className="text-sm text-notion-secondary dark:text-[#888886] mt-1">Create your workspace</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            value={accountName}
            onChange={e => setAccountName(e.target.value)}
            placeholder="Business or workspace name (optional)"
            autoFocus
            className="w-full px-3 py-2 text-sm border border-notion-border dark:border-[#3a3a3a] rounded-lg bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] focus:outline-none focus:border-notion-accent"
          />
          <input
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="Email"
            required
            className="w-full px-3 py-2 text-sm border border-notion-border dark:border-[#3a3a3a] rounded-lg bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] focus:outline-none focus:border-notion-accent"
          />
          <input
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="Password (min. 8 characters)"
            required
            className="w-full px-3 py-2 text-sm border border-notion-border dark:border-[#3a3a3a] rounded-lg bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] focus:outline-none focus:border-notion-accent"
          />
          <input
            type="password"
            value={confirm}
            onChange={e => setConfirm(e.target.value)}
            placeholder="Confirm password"
            required
            className="w-full px-3 py-2 text-sm border border-notion-border dark:border-[#3a3a3a] rounded-lg bg-white dark:bg-[#2a2a2a] text-notion-text dark:text-[#e6e6e4] focus:outline-none focus:border-notion-accent"
          />
          {error && <p className="text-xs text-red-500">{error}</p>}
          <button type="submit" disabled={loading} className="w-full btn-primary py-2">
            {loading ? 'Creating account…' : 'Create account'}
          </button>
        </form>
        <p className="text-center text-xs text-notion-secondary dark:text-[#888886] mt-4">
          Already have an account? <Link to="/login" className="text-notion-accent hover:underline">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
