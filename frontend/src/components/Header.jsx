import { Link, useNavigate } from 'react-router-dom';
import { BookOpen, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Header() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <header
      style={{
        height: 'var(--header-height)',
        backgroundColor: 'var(--color-surface)',
        borderBottom: '1px solid var(--color-border)',
        position: 'sticky',
        top: 0,
        zIndex: 100,
      }}
    >
      <div
        style={{
          maxWidth: 'var(--max-width)',
          height: '100%',
          margin: '0 auto',
          padding: '0 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
        }}
      >
        <Link
          to="/"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontWeight: 700,
            fontSize: '18px',
            color: 'var(--color-primary)',
          }}
        >
          <BookOpen size={22} />
          <span>동영상 강의 시스템</span>
        </Link>

        <nav style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '14px' }}>
          <Link to="/" style={{ color: 'var(--color-text-secondary)', fontWeight: 500 }}>
            전체 강좌
          </Link>

          {user?.role === 'ADMIN' && (
            <>
              <Link to="/admin/courses" style={{ color: 'var(--color-primary)', fontWeight: 600 }}>
                강의 관리
              </Link>
              <Link to="/admin/popups" style={{ color: 'var(--color-primary)', fontWeight: 600 }}>
                팝업 관리
              </Link>
            </>
          )}

          {user ? (
            <>
              <span style={{ color: 'var(--color-text-primary)', fontWeight: 600 }}>
                {user.name}님
              </span>
              <button
                type="button"
                onClick={handleLogout}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'var(--color-surface)',
                  color: 'var(--color-text-secondary)',
                }}
              >
                <LogOut size={15} />
                로그아웃
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                style={{
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text-primary)',
                }}
              >
                로그인
              </Link>
              <Link
                to="/signup"
                style={{
                  padding: '6px 14px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--color-primary)',
                  color: 'var(--color-text-inverse)',
                  fontWeight: 600,
                }}
              >
                회원가입
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}