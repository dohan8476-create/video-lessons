import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import styles from './PopupModal.module.css';

function getDismissStorageKey(user) {
  const scope = user?.id ? `user_${user.id}` : 'guest';
  return `lms_dismissed_popup_${scope}`;
}

// UTC 기준 toISOString() 대신 로컬 날짜(YYYY-MM-DD) 사용
function getLocalDateKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isDismissedToday(storageKey, popupId) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return parsed?.id === popupId && parsed?.date === getLocalDateKey();
  } catch {
    return false;
  }
}

export default function PopupModal() {
  const { user, loading: authLoading } = useAuth();
  const [popup, setPopup] = useState(null);
  const [open, setOpen] = useState(false);

  const storageKey = getDismissStorageKey(user);

  useEffect(() => {
    if (authLoading) return undefined;

    let mounted = true;

    async function fetchActivePopup() {
      try {
        const { data } = await client.get('/popups/active', {
          skipAuthRedirect: true,
        });
        if (!mounted) return;
        if (!data?.popup) {
          setPopup(null);
          setOpen(false);
          return;
        }
        setPopup(data.popup);
        setOpen(!isDismissedToday(storageKey, data.popup.id));
      } catch {
        // 팝업 조회 실패 시 메인 화면 렌더링에 영향 없도록 무시
      }
    }

    fetchActivePopup();
    return () => {
      mounted = false;
    };
  }, [authLoading, storageKey]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  if (!open || !popup) {
    return null;
  }

  const handleDismissToday = () => {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ id: popup.id, date: getLocalDateKey() })
      );
    } catch {
      // 스토리지 접근 불가 환경 무시
    }
    setOpen(false);
  };

  return (
    <div
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-label={popup.title}
      onClick={() => setOpen(false)}
    >
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <h2 className={styles.title}>{popup.title}</h2>
          <button
            type="button"
            className={styles.iconCloseBtn}
            onClick={() => setOpen(false)}
            aria-label="팝업 닫기"
          >
            <X size={18} />
          </button>
        </div>

        <div className={styles.imageWrap}>
          <img src={popup.imageUrl} alt={popup.title} className={styles.image} />
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.dismissBtn}
            onClick={handleDismissToday}
          >
            오늘 하루 보지 않기
          </button>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={() => setOpen(false)}
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
