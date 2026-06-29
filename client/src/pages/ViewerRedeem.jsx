import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext.jsx';
import { fadeIn } from '../utils/motion.js';

export default function ViewerRedeem() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { login } = useAuth();
  const [error, setError] = useState('');

  useEffect(() => {
    fetch(`/api/auth/viewer-login/${token}`)
      .then(async res => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Invalid link');
        login(data.token, data.role);
        navigate('/dashboard', { replace: true });
      })
      .catch(err => setError(err.message));
  }, [token]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-notion-bg">
      <motion.div initial="hidden" animate="visible" variants={fadeIn} className="text-center px-6 max-w-sm">
        {error ? (
          <>
            <p className="text-sm text-red-500 mb-2">{error}</p>
            <p className="text-xs text-notion-secondary">
              This link may have been revoked. Ask the workspace owner for a new one.
            </p>
          </>
        ) : (
          <p className="text-sm text-notion-secondary">Signing in…</p>
        )}
      </motion.div>
    </div>
  );
}
