import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext.jsx';
import { Input } from '../components/ui/Input.jsx';
import { fadeUp, staggerContainer } from '../utils/motion.js';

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
    <div className="min-h-screen flex items-center justify-center bg-canvas">
      <motion.div className="w-full max-w-sm px-6" initial="hidden" animate="visible" variants={staggerContainer}>
        <motion.div custom={0} variants={fadeUp} className="text-center mb-8">
          <h1 className="text-2xl font-bold text-ink">InvoiceOS</h1>
          <p className="text-sm text-muted mt-1">Sign in to your workspace</p>
        </motion.div>
        <motion.form custom={1} variants={fadeUp} onSubmit={handleSubmit} className="space-y-3">
          <Input
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            placeholder="Email"
            autoFocus
          />
          <Input
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="Password"
          />
          {error && <p className="text-xs text-danger">{error}</p>}
          <button type="submit" disabled={loading} className="w-full btn btn-primary py-2">
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </motion.form>
        <motion.p custom={2} variants={fadeUp} className="text-center text-xs text-muted mt-4">
          Don't have an account? <Link to="/register" className="text-accent hover:underline">Create one</Link>
        </motion.p>
      </motion.div>
    </div>
  );
}
