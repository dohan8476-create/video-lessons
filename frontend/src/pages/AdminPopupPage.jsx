import { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, Power, PowerOff } from 'lucide-react';
import client from '../api/client';
import styles from './AdminPopupPage.module.css';

const MAX_IMAGE_SIZE_BYTES = 20 * 1024 * 1024;
const ALLOWED_EXT_REGEX = /\.(png|jpe?g|webp)$/i;

function formatDate(isoString) {
  if (!isoString) return '-';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminPopupPage() {
  const [popups, setPopups] = useState([]);
  const [loading, setLoading] = useState(true);

  const [title, setTitle] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [isActive, setIsActive] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const fileInputRef = useRef(null);

  const fetchPopups = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await client.get('/admin/popups');
      setPopups(data.popups || []);
    } catch (err) {
      setError(err.response?.data?.error || '팝업 목록을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPopups();
  }, [fetchPopups]);

  useEffect(() => {
    if (!imageFile) {
      setPreviewUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(imageFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  const handleFileChange = (e) => {
    setError('');
    setSuccess('');
    const file = e.target.files?.[0] || null;
    if (!file) {
      setImageFile(null);
      return;
    }
    if (!ALLOWED_EXT_REGEX.test(file.name)) {
      setError('PNG, JPG, JPEG, WEBP 이미지 파일만 업로드할 수 있습니다.');
      e.target.value = '';
      setImageFile(null);
      return;
    }
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      setError('파일이 너무 큽니다. 20MB 이하의 이미지를 선택해 주세요.');
      e.target.value = '';
      setImageFile(null);
      return;
    }
    setImageFile(file);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('팝업 제목을 입력해 주세요.');
      return;
    }
    if (!imageFile) {
      setError('팝업 이미지를 선택해 주세요.');
      return;
    }
    if (imageFile.size > MAX_IMAGE_SIZE_BYTES) {
      setError('파일이 너무 큽니다. 20MB 이하의 이미지를 선택해 주세요.');
      return;
    }

    const formData = new FormData();
    formData.append('title', trimmedTitle);
    formData.append('isActive', String(isActive));
    formData.append('image', imageFile);

    setSubmitting(true);
    try {
      await client.post('/admin/popups', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setTitle('');
      setImageFile(null);
      setIsActive(true);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setSuccess(
        isActive
          ? '새 팝업이 활성화되었습니다. 기존 활성 팝업은 자동 비활성화되었습니다.'
          : '팝업이 비활성 상태로 등록되었습니다.'
      );
      await fetchPopups();
    } catch (err) {
      if (err.response?.status === 413) {
        setError('파일이 너무 큽니다.');
      } else {
        setError(err.response?.data?.error || '팝업 등록에 실패했습니다.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivate = async (popupId) => {
    setError('');
    setSuccess('');
    setTogglingId(popupId);
    try {
      await client.patch(`/admin/popups/${popupId}/activate`);
      setSuccess('팝업을 활성화했습니다. 기존 활성 팝업은 자동 비활성화되었습니다.');
      await fetchPopups();
    } catch (err) {
      setError(err.response?.data?.error || '팝업 활성화에 실패했습니다.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeactivate = async (popupId) => {
    setError('');
    setSuccess('');
    setTogglingId(popupId);
    try {
      await client.patch(`/admin/popups/${popupId}/deactivate`);
      setSuccess('팝업을 비활성화했습니다.');
      await fetchPopups();
    } catch (err) {
      setError(err.response?.data?.error || '팝업 비활성화에 실패했습니다.');
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <div className={styles.pageHeader}>
          <h1 className={styles.pageTitle}>팝업 관리</h1>
          <p className={styles.pageSubtitle}>
            메인 화면에 노출할 공지 팝업을 등록하고 관리합니다. 활성 팝업은 동시에 1개만 유지됩니다.
          </p>
        </div>

        {error && <div className={styles.errorBox}>{error}</div>}
        {success && <div className={styles.successBox}>{success}</div>}

        <section className={styles.card}>
          <h2 className={styles.sectionTitle}>새 팝업 등록</h2>

          <form onSubmit={handleSubmit} className={styles.form}>
            <div className={styles.field}>
              <label htmlFor="popup-title" className={styles.label}>
                팝업 제목
              </label>
              <input
                id="popup-title"
                type="text"
                className={styles.input}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="예: 2026 2학기 수강신청 안내"
                maxLength={200}
                disabled={submitting}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="popup-image" className={styles.label}>
                팝업 이미지 (.png, .jpg, .jpeg, .webp / 최대 20MB)
              </label>
              <input
                ref={fileInputRef}
                id="popup-image"
                type="file"
                accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                className={styles.fileInput}
                onChange={handleFileChange}
                disabled={submitting}
              />
            </div>

            {previewUrl && (
              <div className={styles.previewBox}>
                <img src={previewUrl} alt="팝업 미리보기" className={styles.previewImg} />
              </div>
            )}

            <label className={styles.checkboxRow}>
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                disabled={submitting}
              />
              <span>등록 즉시 메인 화면에 활성화 (기존 활성 팝업은 자동 비활성화)</span>
            </label>

            <div className={styles.formActions}>
              <button type="submit" className={styles.submitBtn} disabled={submitting}>
                <ImagePlus size={16} />
                <span>{submitting ? '등록 중...' : '팝업 등록'}</span>
              </button>
            </div>
          </form>
        </section>

        <section className={styles.card}>
          <div className={styles.listHeader}>
            <h2 className={styles.sectionTitle}>등록된 팝업 목록</h2>
            <span className={styles.totalCount}>총 {popups.length}건</span>
          </div>

          {loading ? (
            <div className={styles.emptyBox}>팝업 목록을 불러오는 중입니다...</div>
          ) : popups.length === 0 ? (
            <div className={styles.emptyBox}>등록된 팝업이 없습니다.</div>
          ) : (
            <div className={styles.list}>
              {popups.map((popup) => (
                <div key={popup.id} className={styles.listItem}>
                  <div className={styles.itemThumb}>
                    {popup.imageUrl && (
                      <img src={popup.imageUrl} alt={popup.title} className={styles.itemImg} />
                    )}
                  </div>

                  <div className={styles.itemInfo}>
                    <div className={styles.itemTop}>
                      <span
                        className={
                          popup.isActive ? styles.badgeActive : styles.badgeInactive
                        }
                      >
                        {popup.isActive ? '활성' : '비활성'}
                      </span>
                      <h3 className={styles.itemTitle}>{popup.title}</h3>
                    </div>
                    <p className={styles.itemDate}>등록일: {formatDate(popup.createdAt)}</p>
                  </div>

                  <div className={styles.itemActions}>
                    {popup.isActive ? (
                      <button
                        type="button"
                        className={styles.deactivateBtn}
                        disabled={togglingId === popup.id}
                        onClick={() => handleDeactivate(popup.id)}
                      >
                        <PowerOff size={15} />
                        <span>
                          {togglingId === popup.id ? '처리 중...' : '비활성화'}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={styles.activateBtn}
                        disabled={togglingId === popup.id}
                        onClick={() => handleActivate(popup.id)}
                      >
                        <Power size={15} />
                        <span>
                          {togglingId === popup.id ? '처리 중...' : '활성화'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}