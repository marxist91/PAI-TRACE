import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import {
  ArrowRight,
  Eye,
  EyeSlash,
  LockKey,
  Anchor,
  Truck,
  Warehouse,
  EnvelopeSimple,
} from '@phosphor-icons/react';

import { OcreBrand, ThemeSwitch } from '../components/OcreBrand';

export default function LoginPage() {
  const navigate = useNavigate();
  const { login, isAuthenticated, isLoading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await login({ email, password, rememberMe });
      setPassword('');
      navigate('/', { replace: true });
    } catch (err: any) {
      setError(err.response?.data?.error || 'Erreur de connexion');
    } finally {
      setLoading(false);
    }
  };

  if (isLoading) return <p role="status">Vérification de la session…</p>;
  if (isAuthenticated) return <Navigate to="/" replace />;
  return (
    <main className="ocre">
      <section id="login">
        <div className="poster">
          <div className="pitch">
            <h1>
              Contrôler chaque
              <br />
              transfert.
            </h1>
            <p>Suivez vos conteneurs du Port Autonome de Lomé jusqu’au port sec de la PIA.</p>
          </div>
          <img className="yard" src="/port-ocre.svg" alt="" />
          <div className="corridor">
            <Anchor size={22} /> Port de Lomé <b />
            <Truck size={24} />
            <b /> <Warehouse size={22} /> Port sec PIA
          </div>
        </div>
        <div className="access">
          <ThemeSwitch className="switch" />
          <div className="accessbox">
            <OcreBrand />
            <h2>Accès aux opérations</h2>
            <p>Connectez-vous à votre espace de travail.</p>
            {error && <p role="alert">{error}</p>}
            <form className="fields" onSubmit={handleSubmit}>
              <label htmlFor="loginEmail">Adresse e-mail</label>
              <div className="input">
                <EnvelopeSimple size={21} />
                <input
                  id="loginEmail"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="prenom.nom@exemple.tg"
                  autoComplete="email"
                  required
                />
              </div>
              <label htmlFor="loginPassword">Mot de passe</label>
              <div className="input">
                <LockKey size={21} />
                <input
                  id="loginPassword"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Votre mot de passe"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="icon"
                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeSlash size={21} /> : <Eye size={21} />}
                </button>
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(event) => setRememberMe(event.target.checked)}
                  aria-describedby="session-help"
                />
                Se souvenir de moi
              </label>
              <small id="session-help">7 jours sur cet appareil. À éviter sur un poste partagé.</small>
              <button type="submit" disabled={loading} className="btn primary">
                {loading ? 'Connexion…' : 'Se connecter'} <ArrowRight size={20} />
              </button>
            </form>
          </div>
        </div>
      </section>
    </main>
  );
}
