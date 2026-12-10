import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Star, Trash2 } from 'lucide-react';
import client from '../api/client';
import { useAuth } from '../context/AuthContext';
import useLeaveGuard from '../hooks/useLeaveGuard';
import { formatDateTime } from '../utils/time';
import styles from './ReviewSection.module.css';

const MAX_CONTENT = 2000; // 백엔드 reviews.js와 같은 제한
const RATING_LABELS = ['', '별로예요', '아쉬워요', '보통이에요', '좋아요', '최고예요'];
const LEAVE_MESSAGE = '저장되지 않은 수강평이 있습니다. 정말 이동하시겠습니까?';

function errorMessage(err, fallback) {
    return err.response?.data?.error || fallback;
}

// 읽기 전용 별 5개: 회색 별 위에 노란 별을 (점수/5) 너비만큼 겹쳐서 4.5 같은 소수도 표시
function StarDisplay({ value, size = 16 }) {
    const percent = Math.max(0, Math.min(5, Number(value) || 0)) * 20;
    const stars = [1, 2, 3, 4, 5].map((n) => <Star key={n} size={size} aria-hidden="true" />);
    return (
        <span className={styles.starDisplay} role="img" aria-label={`${value ?? 0}점 / 5점`}>
      <span className={styles.starsEmpty}>{stars}</span>
      <span className={styles.starsFilled} style={{ width: `${percent}%` }}>
        {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} size={size} fill="currentColor" aria-hidden="true" />
        ))}
      </span>
    </span>
    );
}

// 별점 입력: 실제 radio 5개(키보드 ←→ 지원) + 마우스를 올리면 미리보기
function StarInput({ name, value, onChange }) {
    const [hover, setHover] = useState(0);
    const shown = hover || value;

    return (
        <div className={styles.starInputRow}>
            <div className={styles.starInput} role="radiogroup" aria-label="별점" onMouseLeave={() => setHover(0)}>
                {[1, 2, 3, 4, 5].map((n) => (
                    <label key={n} className={styles.starOption} onMouseEnter={() => setHover(n)}>
                        <input
                            type="radio"
                            name={name}
                            value={n}
                            checked={value === n}
                            onChange={() => onChange(n)}
                            className={styles.srOnly}
                            aria-label={`${n}점`}
                        />
                        <Star
                            size={28}
                            aria-hidden="true"
                            className={n <= shown ? styles.starOn : styles.starOff}
                            fill={n <= shown ? 'currentColor' : 'none'}
                        />
                    </label>
                ))}
            </div>
            <span className={styles.starLabel}>{shown ? `${shown}점 · ${RATING_LABELS[shown]}` : '별점을 선택하세요.'}</span>
        </div>
    );
}

/**
 * [B] 강좌 상세 > 수강평 탭
 * - courseId: 강좌 id
 * - isEnrolled: 수강신청 여부 (상세 API 값) → true인 수강생만 작성/수정 가능
 * - onStatsChange({ avgRating, reviewCount }): 저장 후 상세 페이지 상단 평점·개수 갱신용 (선택)
 */
export default function ReviewSection({ courseId, isEnrolled, onStatsChange }) {
    const { user } = useAuth();
    const formId = useId();
    const isAdmin = user?.role === 'ADMIN';
    const canWrite = !!user && !isAdmin && isEnrolled;

    const [data, setData] = useState({ avgRating: null, reviewCount: 0, reviews: [], myReview: null });
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [reloadKey, setReloadKey] = useState(0);

    const [editing, setEditing] = useState(false);
    const [rating, setRating] = useState(0);
    const [content, setContent] = useState('');
    const [saving, setSaving] = useState(false);
    const [formError, setFormError] = useState('');
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState('');

    useEffect(() => {
        let active = true;
        setLoading(true);
        setLoadError('');
        client
            .get(`/courses/${courseId}/reviews`, { skipAuthRedirect: true })
            .then(({ data: body }) => {
                if (active) setData(body);
            })
            .catch((err) => {
                if (active) setLoadError(errorMessage(err, '수강평을 불러오지 못했습니다.'));
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [courseId, user?.id, reloadKey]);

    const { myReview } = data;
    // 내 수강평이 없으면 작성 폼을 바로 보여주고, 있으면 [수정]을 눌렀을 때만 폼을 보여줌
    const formOpen = canWrite && !loading && !loadError && (!myReview || editing);

    const dirty = formOpen && (myReview
        ? rating !== myReview.rating || content.trim() !== myReview.content
        : rating > 0 || content.trim() !== '');
    useLeaveGuard(dirty, LEAVE_MESSAGE);

    const startEdit = () => {
        setRating(myReview.rating);
        setContent(myReview.content);
        setFormError('');
        setEditing(true);
    };

    const cancelEdit = () => {
        if (dirty && !window.confirm('수정 중인 내용을 취소하시겠습니까?')) return;
        setEditing(false);
        setFormError('');
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        const text = content.trim();
        if (!rating) {
            setFormError('별점을 선택하세요.');
            return;
        }
        if (!text) {
            setFormError('수강평 내용을 입력하세요.');
            return;
        }

        setSaving(true);
        setFormError('');
        try {
            const { data: body } = await client.put(`/courses/${courseId}/reviews`, { rating, content: text });
            // 방금 저장한 내 수강평을 목록 맨 위로 (목록은 최근 수정순)
            setData((prev) => ({
                avgRating: body.avgRating,
                reviewCount: body.reviewCount,
                reviews: [body.review, ...prev.reviews.filter((review) => review.id !== body.review.id)],
                myReview: body.review,
            }));
            setEditing(false);
            setRating(0);
            setContent('');
            onStatsChange?.({ avgRating: body.avgRating, reviewCount: body.reviewCount });
        } catch (err) {
            setFormError(errorMessage(err, '수강평을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'));
        } finally {
            setSaving(false);
        }
    };

    // 내 수강평 삭제 → 목록·평점 갱신, 작성 폼이 다시 열려 새로 쓸 수 있음
    const handleDelete = async () => {
        if (!window.confirm('내 수강평을 삭제하시겠습니까? 삭제한 수강평은 되돌릴 수 없습니다.')) return;

        setDeleting(true);
        setDeleteError('');
        try {
            const { data: body } = await client.delete(`/courses/${courseId}/reviews`);
            setData((prev) => ({
                avgRating: body.avgRating,
                reviewCount: body.reviewCount,
                reviews: prev.reviews.filter((review) => review.id !== prev.myReview?.id),
                myReview: null,
            }));
            setEditing(false);
            setRating(0);
            setContent('');
            onStatsChange?.({ avgRating: body.avgRating, reviewCount: body.reviewCount });
        } catch (err) {
            setDeleteError(errorMessage(err, '수강평을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.'));
        } finally {
            setDeleting(false);
        }
    };

    // 작성 권한이 없을 때 안내 문구
    let notice = null;
    if (!user) {
        notice = (
            <>
                수강평은 수강신청한 수강생만 작성할 수 있습니다. <Link to="/login">로그인</Link> 후 수강신청해 주세요.
            </>
        );
    } else if (isAdmin) {
        notice = '관리자 계정은 수강평을 작성할 수 없습니다.';
    } else if (!isEnrolled) {
        notice = '수강신청을 하면 수강평을 작성할 수 있습니다.';
    }

    const contentFieldId = `${formId}-content`;

    return (
        <section className={styles.wrapper} aria-labelledby={`${formId}-heading`}>
            <div className={styles.summary}>
                <h2 id={`${formId}-heading`} className={styles.heading}>
                    수강평
                </h2>
                {data.avgRating !== null ? (
                    <div className={styles.average}>
                        <strong className={styles.averageValue}>{data.avgRating.toFixed(1)}</strong>
                        <StarDisplay value={data.avgRating} size={20} />
                        <span className={styles.count}>수강평 {data.reviewCount}개</span>
                    </div>
                ) : (
                    <div className={styles.average}>
                        <span className={styles.noRating}>평점 없음</span>
                        <span className={styles.count}>수강평 0개</span>
                    </div>
                )}
            </div>

            {notice && <p className={styles.notice}>{notice}</p>}

            {formOpen && (
                <form className={styles.form} onSubmit={handleSubmit} noValidate>
                    <p className={styles.formTitle}>{myReview ? '내 수강평 수정' : '수강평 작성'}</p>
                    <StarInput name={`${formId}-rating`} value={rating} onChange={setRating} />

                    <div className={styles.fieldHead}>
                        <label htmlFor={contentFieldId}>내용</label>
                        <span className={content.length > MAX_CONTENT * 0.9 ? styles.counterNear : styles.counter}>
              {content.length}/{MAX_CONTENT}
            </span>
                    </div>
                    <textarea
                        id={contentFieldId}
                        className={styles.textarea}
                        rows={4}
                        value={content}
                        maxLength={MAX_CONTENT}
                        onChange={(e) => setContent(e.target.value)}
                        placeholder="강의가 어땠는지 다른 수강생에게 알려 주세요."
                    />

                    {formError && (
                        <p className={styles.formError} role="alert">
                            {formError}
                        </p>
                    )}

                    <div className={styles.formActions}>
                        {myReview && (
                            <button type="button" className={styles.ghostButton} onClick={cancelEdit}>
                                취소
                            </button>
                        )}
                        <button
                            type="submit"
                            className={styles.primaryButton}
                            disabled={saving || !rating || !content.trim() || (!!myReview && !dirty)}
                        >
                            {saving ? '저장 중' : myReview ? '수정 저장' : '수강평 등록'}
                        </button>
                    </div>
                </form>
            )}

            {loading ? (
                <p className={styles.state}>수강평을 불러오는 중입니다.</p>
            ) : loadError ? (
                <div className={styles.state}>
                    <p className={styles.stateError}>{loadError}</p>
                    <button type="button" className={styles.ghostButton} onClick={() => setReloadKey((k) => k + 1)}>
                        다시 불러오기
                    </button>
                </div>
            ) : data.reviews.length === 0 ? (
                <p className={styles.state}>아직 수강평이 없습니다. 첫 수강평을 남겨 주세요.</p>
            ) : (
                <ul className={styles.list}>
                    {data.reviews.map((review) => {
                        const isMine = myReview?.id === review.id;
                        const edited = review.updatedAt !== review.createdAt;
                        return (
                            <li key={review.id} className={isMine ? `${styles.item} ${styles.itemMine}` : styles.item}>
                                <div className={styles.itemHead}>
                                    <StarDisplay value={review.rating} size={14} />
                                    <span className={styles.author}>{review.userName}</span>
                                    {isMine && <span className={styles.badgeMine}>내 수강평</span>}
                                    <span className={styles.date}>
                    {formatDateTime(review.updatedAt)}
                                        {edited && ' (수정됨)'}
                  </span>
                                    {isMine && !editing && (
                                        <span className={styles.itemActions}>
                                            {canWrite && (
                                                <button type="button" className={styles.editButton} onClick={startEdit} disabled={deleting}>
                                                    <Pencil size={13} aria-hidden="true" />
                                                    수정
                                                </button>
                                            )}
                                            <button type="button" className={styles.deleteButton} onClick={handleDelete} disabled={deleting}>
                                                <Trash2 size={13} aria-hidden="true" />
                                                {deleting ? '삭제 중' : '삭제'}
                                            </button>
                                        </span>
                                    )}
                                </div>
                                <p className={styles.content}>{review.content}</p>
                                {isMine && deleteError && (
                                    <p className={styles.formError} role="alert">
                                        {deleteError}
                                    </p>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}