import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import styles from './SignupPage.module.css';

export default function SignupPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  const [loginId, setLoginId] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!loading && user) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const trimmedId = loginId.trim();
    const trimmedName = name.trim();

    if (!trimmedId || !trimmedName || !password || !passwordConfirm) {
      setError('모든 항목을 입력해 주세요.');
      return;
    }
    if (trimmedId.length < 2 || trimmedId.length > 50) {
      setError('아이디는 2자 이상 50자 이하로 입력해 주세요.');
      return;
    }
    if (password.length < 4) {
      setError('비밀번호는 4자 이상 입력해 주세요.');
      return;
    }
    if (password !== passwordConfirm) {
      setError('비밀번호와 비밀번호 확인이 일치하지 않습니다.');
      return;
    }

    setSubmitting(true);
    try {
      await client.post('/auth/signup', {
        loginId: trimmedId,
        name: trimmedName,
        password,
      });
      navigate('/login', {
        replace: true,
        state: { message: '회원가입이 완료되었습니다. 로그인해 주세요.' },
      });
    } catch (err) {
      setError(err.response?.data?.error || '회원가입에 실패했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.wrapper}>
      <div className={styles.card}>
        <div className={styles.header}>
          <div className={styles.iconBadge}>
            <UserPlus size={24} />
          </div>
          <h1 className={styles.title}>회원가입</h1>
          <p className={styles.subtitle}>수강자 계정을 생성하고 강의를 학습해 보세요.</p>
        </div>

        {error && <div className={styles.errorBox}>{error}</div>}

        <form onSubmit={handleSubmit} className={styles.form} noValidate>
          <div className={styles.field}>
            <label htmlFor="signup-loginId" className={styles.label}>
              아이디
            </label>
            <input
              id="signup-loginId"
              type="text"
              className={styles.input}
              value={loginId}
              onChange={(e) => setLoginId(e.target.value)}
              placeholder="2~50자 아이디"
              autoComplete="username"
              disabled={submitting}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="signup-name" className={styles.label}>
              이름
            </label>
            <input
              id="signup-name"
              type="text"
              className={styles.input}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="이름을 입력하세요"
              autoComplete="name"
              disabled={submitting}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="signup-password" className={styles.label}>
              비밀번호
            </label>
            <input
              id="signup-password"
              type="password"
              className={styles.input}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="4자 이상 비밀번호"
              autoComplete="new-password"
              disabled={submitting}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="signup-passwordConfirm" className={styles.label}>
              비밀번호 확인
            </label>
            <input
              id="signup-passwordConfirm"
              type="password"
              className={styles.input}
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              placeholder="비밀번호를 한 번 더 입력하세요"
              autoComplete="new-password"
              disabled={submitting}
            />
          </div>

          <button type="submit" className={styles.submitBtn} disabled={submitting}>
            {submitting ? '가입 처리 중...' : '회원가입'}
          </button>
        </form>

        <div className={styles.footer}>
          이미 계정이 있으신가요?{' '}
          <Link to="/login" className={styles.link}>
            로그인
          </Link>
        </div>
      </div>
    </div>
  );
}