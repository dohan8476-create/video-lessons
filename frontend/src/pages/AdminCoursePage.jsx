import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExternalLink, FileUp, ImagePlus, Pencil, PencilLine, Plus, Trash2, Upload } from 'lucide-react';
import client from '../api/client';
import useLeaveGuard from '../hooks/useLeaveGuard';
import CurriculumList from '../components/CurriculumList';
import LessonUploadModal from '../pages/LessonUploadModel';
import styles from './AdminCoursePage.module.css';

const LIST_LIMIT = 100; // A의 목록 API 최대 limit
const THUMB_MAX_MB = 10; // 백엔드 썸네일 업로드 제한과 같음
const THUMB_EXT_REGEX = /\.(png|jpe?g|webp)$/i;
const LIMITS = { title: 200, instructorName: 100, description: 5000, sectionTitle: 200 };

function errorMessage(err, fallback) {
    return err.response?.data?.error || fallback;
}

//URL의 ?courseId 값 → 양의 정수 또는 null
function parseId(value) {
    return /^\d+$/.test(value ?? '') && Number(value) > 0 ? Number(value) : null;
}

export default function AdminCoursePage() {
    const [searchParams, setSearchParams] = useSearchParams();
    const selectedId = parseId(searchParams.get('courseId'));

    const [courses, setCourses] = useState([]);
    const [listLoading, setListLoading] = useState(true);
    const [listError, setListError] = useState('');
    const [listReloadKey, setListReloadKey] = useState(0);

    const [creating, setCreating] = useState(false);
    const [editing, setEditing] = useState(false);
    const [formDirty, setFormDirty] = useState(false);

    const [course, setCourse] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState('');
    const [detailReloadKey, setDetailReloadKey] = useState(0);

    const [notice, setNotice] = useState(null); // { type: 'success' | 'error', text }
    const [busy, setBusy] = useState(false);
    const [uploadTarget, setUploadTarget] = useState(null);

    const [sectionTitle, setSectionTitle] = useState('');
    const [sectionOrder, setSectionOrder] = useState('');
    const [sectionSaving, setSectionSaving] = useState(false);

    //강좌 목록 (GET /api/courses, 최신순)
    useEffect(() => {
        let active = true;
        setListLoading(true);
        setListError('');
        client
            .get('/courses', { params: { page: 1, limit: LIST_LIMIT, sort: 'latest' } })
            .then(({ data }) => {
                if (active) setCourses(data.items || []);
            })
            .catch((err) => {
                if (active) setListError(errorMessage(err, '강좌 목록을 불러오지 못했습니다.'));
            })
            .finally(() => {
                if (active) setListLoading(false);
            });
        return () => {
            active = false;
        };
    }, [listReloadKey]);

    //선택한 강좌의 상세·커리큘럼
    useEffect(() => {
        if (!selectedId) {
            setCourse(null);
            setDetailError('');
            return undefined;
        }
        let active = true;
        setCourse((prev) => (prev?.id === selectedId ? prev : null));
        setDetailLoading(true);
        setDetailError('');
        client
            .get(`/courses/${selectedId}`)
            .then(({ data }) => {
                if (active) setCourse(data);
            })
            .catch((err) => {
                if (active) {
                    setCourse(null);
                    setDetailError(errorMessage(err, '강좌 정보를 불러오지 못했습니다.'));
                }
            })
            .finally(() => {
                if (active) setDetailLoading(false);
            });
        return () => {
            active = false;
        };
    }, [selectedId, detailReloadKey]);

    //성공 안내 4초 뒤 자동으로 사라짐
    useEffect(() => {
        if (notice?.type !== 'success') return undefined;
        const timer = window.setTimeout(() => setNotice(null), 4000);
        return () => window.clearTimeout(timer);
    }, [notice]);

    const reloadDetail = () => setDetailReloadKey((k) => k + 1);

    //등록·수정 폼에 입력 중인 내용이 있으면 확인
    const confirmLeaveForm = () =>
        !(creating || editing) || !formDirty || window.confirm('작성 중인 강좌 정보가 있습니다. 작성을 취소하시겠습니까?');

    const selectCourse = (id) => {
        if (!confirmLeaveForm()) return;
        setCreating(false);
        setEditing(false);
        setNotice(null);
        setSectionTitle('');
        setSectionOrder('');
        setSearchParams({ courseId: String(id) });
    };

    const openCreate = () => {
        if (!confirmLeaveForm()) return;
        setNotice(null);
        setEditing(false);
        setCreating(true);
    };

    const openEdit = () => {
        setNotice(null);
        setEditing(true);
    };

    const closeForm = () => {
        if (!confirmLeaveForm()) return;
        setCreating(false);
        setEditing(false);
    };

    const handleCreated = (created) => {
        setCreating(false);
        setFormDirty(false);
        setListReloadKey((k) => k + 1);
        setSearchParams({ courseId: String(created.id) });
        setNotice({ type: 'success', text: `"${created.title}" 강좌를 등록했습니다. 이제 섹션을 추가해 주세요.` });
    };

    const handleEdited = (edited) => {
        setEditing(false);
        setFormDirty(false);
        setListReloadKey((k) => k + 1); // 목록의 제목·강의자명도 갱신
        reloadDetail();
        setNotice({ type: 'success', text: `"${edited.title}" 강좌 정보를 수정했습니다.` });
    };

    //강좌 삭제: 실수 방지를 위해 강좌 제목을 그대로 입력해야 삭제
    const handleDeleteCourse = async () => {
        const lessonTotal = course.sections.reduce((sum, section) => sum + section.lessons.length, 0);
        const typed = window.prompt(
            `"${course.title}" 강좌를 삭제합니다.\n` +
            `섹션 ${course.sections.length}개·세션 ${lessonTotal}개와 업로드 파일, ` +
            `수강생 ${course.studentCount}명의 수강신청·진도·수강평 ${course.reviewCount}개·질문이 모두 삭제되며 되돌릴 수 없습니다.\n\n` +
            '삭제하려면 강좌 제목을 그대로 입력하세요.'
        );
        if (typed === null) return; // 취소
        if (typed.trim() !== course.title) {
            setNotice({ type: 'error', text: '강좌 제목이 일치하지 않아 삭제하지 않았습니다.' });
            return;
        }

        setBusy(true);
        setNotice(null);
        try {
            const { data } = await client.delete(`/admin/courses/${course.id}`);
            setSearchParams({}); // 선택 해제 → 오른쪽은 안내 화면
            setListReloadKey((k) => k + 1);
            setNotice({
                type: 'success',
                text: `"${course.title}" 강좌를 삭제했습니다. (세션 ${data.deletedLessonCount}개 함께 삭제)`,
            });
        } catch (err) {
            setNotice({ type: 'error', text: errorMessage(err, '강좌를 삭제하지 못했습니다.') });
        } finally {
            setBusy(false);
        }
    };

    //섹션·세션 이름 변경: 현재 제목을 채운 입력창 → 바뀐 경우에만 PATCH
    const askNewTitle = (label, currentTitle) => {
        const typed = window.prompt(`새 ${label} 제목을 입력하세요. (최대 ${LIMITS.sectionTitle}자)`, currentTitle);
        if (typed === null) return null; // 취소
        const title = typed.trim();
        if (title === currentTitle) return null; // 변경 없음
        if (!title) {
            setNotice({ type: 'error', text: `${label} 제목을 입력해 주세요.` });
            return null;
        }
        if (title.length > LIMITS.sectionTitle) {
            setNotice({ type: 'error', text: `${label} 제목은 ${LIMITS.sectionTitle}자 이하입니다.` });
            return null;
        }
        return title;
    };

    const handleRenameSection = (section) => {
        const title = askNewTitle('섹션', section.title);
        if (!title) return;
        runAction(() => client.patch(`/admin/sections/${section.id}`, { title }), `섹션 이름을 "${title}"(으)로 변경했습니다.`);
    };

    const handleRenameLesson = (lesson) => {
        const title = askNewTitle('세션', lesson.title);
        if (!title) return;
        runAction(() => client.patch(`/admin/lessons/${lesson.id}`, { title }), `세션 이름을 "${title}"(으)로 변경했습니다.`);
    };

    //삭제 등 단순 요청 공통 처리: 실행 → 안내 → 다시 불러오기
    const runAction = async (request, successText) => {
        setBusy(true);
        setNotice(null);
        try {
            const { data } = await request();
            setNotice({ type: 'success', text: typeof successText === 'function' ? successText(data) : successText });
            reloadDetail();
        } catch (err) {
            setNotice({ type: 'error', text: errorMessage(err, '요청을 처리하지 못했습니다.') });
        } finally {
            setBusy(false);
        }
    };

    const handleAddSection = async (event) => {
        event.preventDefault();
        const title = sectionTitle.trim();
        if (!title) {
            setNotice({ type: 'error', text: '섹션 제목을 입력해 주세요.' });
            return;
        }
        const body = { title };
        if (sectionOrder !== '') body.sortOrder = Number(sectionOrder);

        setSectionSaving(true);
        setNotice(null);
        try {
            await client.post(`/admin/courses/${course.id}/sections`, body);
            setSectionTitle('');
            setSectionOrder('');
            setNotice({ type: 'success', text: `"${title}" 섹션을 추가했습니다.` });
            reloadDetail();
        } catch (err) {
            setNotice({ type: 'error', text: errorMessage(err, '섹션을 추가하지 못했습니다.') });
        } finally {
            setSectionSaving(false);
        }
    };

    const handleDeleteSection = (section) => {
        const count = section.lessons.length;
        const message =
            count > 0
                ? `"${section.title}" 섹션과 포함된 세션 ${count}개를 삭제하시겠습니까?\n업로드된 파일도 함께 삭제되며 되돌릴 수 없습니다.`
                : `"${section.title}" 섹션을 삭제하시겠습니까?`;
        if (!window.confirm(message)) return;
        runAction(
            () => client.delete(`/admin/sections/${section.id}`),
            (data) => `섹션을 삭제했습니다. (세션 ${data.deletedLessonCount}개 함께 삭제)`
        );
    };

    const handleDeleteLesson = (lesson) => {
        if (!window.confirm(`"${lesson.title}" 세션을 삭제하시겠습니까?\n업로드된 파일도 함께 삭제되며 되돌릴 수 없습니다.`)) return;
        runAction(() => client.delete(`/admin/lessons/${lesson.id}`), '세션을 삭제했습니다.');
    };

    const handleUploaded = (message) => {
        setUploadTarget(null);
        setNotice({ type: 'success', text: message });
        reloadDetail();
    };

    const closeUpload = useCallback(() => setUploadTarget(null), []);

    const renderSectionActions = (section) => (
        <>
            <button
                type="button"
                className={styles.smallButton}
                onClick={() => setUploadTarget({ mode: 'create', section })}
                disabled={busy}
            >
                <Upload size={14} aria-hidden="true" />
                세션 추가
            </button>
            <button
                type="button"
                className={styles.smallButton}
                onClick={() => handleRenameSection(section)}
                disabled={busy}
                aria-label={`${section.title} 섹션 이름 변경`}
            >
                <PencilLine size={14} aria-hidden="true" />
            </button>
            <button
                type="button"
                className={styles.dangerButton}
                onClick={() => handleDeleteSection(section)}
                disabled={busy}
                aria-label={`${section.title} 섹션 삭제`}
            >
                <Trash2 size={14} aria-hidden="true" />
            </button>
        </>
    );

    const renderLessonActions = (lesson) => (
        <>
            {lesson.type === 'MATERIAL' && (
                <button
                    type="button"
                    className={styles.smallButton}
                    onClick={() => setUploadTarget({ mode: 'replace', lesson })}
                    disabled={busy}
                >
                    <FileUp size={14} aria-hidden="true" />
                    자료 교체
                </button>
            )}
            <button
                type="button"
                className={styles.smallButton}
                onClick={() => handleRenameLesson(lesson)}
                disabled={busy}
                aria-label={`${lesson.title} 세션 이름 변경`}
            >
                <PencilLine size={14} aria-hidden="true" />
            </button>
            <button
                type="button"
                className={styles.dangerButton}
                onClick={() => handleDeleteLesson(lesson)}
                disabled={busy}
                aria-label={`${lesson.title} 세션 삭제`}
            >
                <Trash2 size={14} aria-hidden="true" />
            </button>
        </>
    );

    const lessonCount = course ? course.sections.reduce((sum, section) => sum + section.lessons.length, 0) : 0;

    let panel;
    if (creating) {
        panel = <CourseForm onSaved={handleCreated} onCancel={closeForm} onDirtyChange={setFormDirty} />;
    } else if (editing && course) {
        panel = <CourseForm course={course} onSaved={handleEdited} onCancel={closeForm} onDirtyChange={setFormDirty} />;
    } else if (!selectedId) {
        panel = <p className={styles.placeholder}>왼쪽 목록에서 강좌를 선택하거나 새 강좌를 등록하세요.</p>;
    } else if (detailError) {
        panel = (
            <div className={styles.placeholder}>
                <p className={styles.errorText}>{detailError}</p>
                <button type="button" className={styles.ghostButton} onClick={reloadDetail}>
                    다시 불러오기
                </button>
            </div>
        );
    } else if (!course) {
        panel = <p className={styles.placeholder}>강좌 정보를 불러오는 중입니다.</p>;
    } else {
        panel = (
            <div className={styles.manage}>
                <div className={styles.courseHead}>
                    <div className={styles.courseHeadText}>
                        <h2 className={styles.courseTitle}>{course.title}</h2>
                        <p className={styles.courseMeta}>
                            {course.instructorName} · 수강생 {course.studentCount}명 · 섹션 {course.sections.length}개 · 세션 {lessonCount}개
                        </p>
                    </div>
                    <div className={styles.courseHeadActions}>
                        <Link to={`/courses/${course.id}`} className={styles.ghostButton}>
                            <ExternalLink size={14} aria-hidden="true" />
                            상세 페이지 보기
                        </Link>
                        <button type="button" className={styles.ghostButton} onClick={openEdit} disabled={busy}>
                            <Pencil size={14} aria-hidden="true" />
                            정보 수정
                        </button>
                        <button type="button" className={styles.dangerGhostButton} onClick={handleDeleteCourse} disabled={busy}>
                            <Trash2 size={14} aria-hidden="true" />
                            강좌 삭제
                        </button>
                    </div>
                </div>

                <form className={styles.sectionForm} onSubmit={handleAddSection} noValidate>
                    <input
                        className={styles.input}
                        value={sectionTitle}
                        maxLength={LIMITS.sectionTitle}
                        onChange={(e) => setSectionTitle(e.target.value)}
                        placeholder="새 섹션 제목 (예: 3주차 API 설계)"
                        aria-label="새 섹션 제목"
                    />
                    <input
                        className={`${styles.input} ${styles.orderInput}`}
                        type="number"
                        min={1}
                        max={10000}
                        value={sectionOrder}
                        onChange={(e) => setSectionOrder(e.target.value)}
                        placeholder="순서(선택)"
                        aria-label="정렬 순서 (비우면 맨 뒤)"
                    />
                    <button type="submit" className={styles.primaryButton} disabled={sectionSaving || !sectionTitle.trim()}>
                        <Plus size={15} aria-hidden="true" />
                        {sectionSaving ? '추가 중' : '섹션 추가'}
                    </button>
                </form>

                <div className={detailLoading ? styles.reloading : undefined}>
                    <CurriculumList
                        sections={course.sections}
                        canAccess
                        showProgress={false}
                        renderSectionActions={renderSectionActions}
                        renderLessonActions={renderLessonActions}
                    />
                </div>
            </div>
        );
    }

    return (
        <div className={styles.page}>
            <div className={styles.container}>
                <div className={styles.pageHeader}>
                    <div>
                        <h1 className={styles.pageTitle}>강좌 관리</h1>
                        <p className={styles.pageSubtitle}>강좌를 등록하고 섹션·세션(동영상/자료)을 관리합니다.</p>
                    </div>
                    <button type="button" className={styles.primaryButton} onClick={openCreate} disabled={creating}>
                        <Plus size={16} aria-hidden="true" />새 강좌 등록
                    </button>
                </div>

                {notice && (
                    <div className={notice.type === 'success' ? styles.successBox : styles.errorBox} role={notice.type === 'success' ? 'status' : 'alert'}>
                        {notice.text}
                    </div>
                )}

                <div className={styles.layout}>
                    <aside className={styles.listCard} aria-label="강좌 목록">
                        <div className={styles.listHead}>
                            강좌 목록 <span className={styles.listCount}>{courses.length}</span>
                        </div>
                        {listLoading ? (
                            <p className={styles.listState}>불러오는 중입니다.</p>
                        ) : listError ? (
                            <div className={styles.listState}>
                                <p className={styles.errorText}>{listError}</p>
                                <button type="button" className={styles.ghostButton} onClick={() => setListReloadKey((k) => k + 1)}>
                                    다시 불러오기
                                </button>
                            </div>
                        ) : courses.length === 0 ? (
                            <p className={styles.listState}>등록된 강좌가 없습니다.</p>
                        ) : (
                            <ul className={styles.courseList}>
                                {courses.map((item) => (
                                    <li key={item.id}>
                                        <button
                                            type="button"
                                            className={`${styles.courseItem} ${!creating && item.id === selectedId ? styles.courseItemActive : ''}`}
                                            aria-current={!creating && item.id === selectedId ? 'true' : undefined}
                                            onClick={() => selectCourse(item.id)}
                                        >
                                            <span className={styles.courseItemTitle}>{item.title}</span>
                                            <span className={styles.courseItemMeta}>
                        {item.instructorName} · 수강생 {item.studentCount}명
                      </span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </aside>

                    <section className={styles.panelCard}>{panel}</section>
                </div>
            </div>

            {uploadTarget && <LessonUploadModal target={uploadTarget} onUploaded={handleUploaded} onClose={closeUpload} />}
        </div>
    );
}

// - course 없음: 새 강좌 등록 (POST /api/admin/courses)
// - course 있음: 기존 강좌 수정 (PUT /api/admin/courses/:id, 썸네일 유지·교체·제거)
function CourseForm({ course, onSaved, onCancel, onDirtyChange }) {
    const isEdit = !!course;
    const formId = useId();
    const initialValues = {
        title: course?.title ?? '',
        instructorName: course?.instructorName ?? '',
        description: course?.description ?? '',
    };
    const [values, setValues] = useState(initialValues);
    const [thumbnail, setThumbnail] = useState(null); // 새로 고른 파일
    const [removeExisting, setRemoveExisting] = useState(false); // 기존 썸네일 제거 예약
    const [previewUrl, setPreviewUrl] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const fileInputRef = useRef(null);

    const existingUrl = isEdit && !removeExisting ? course.thumbnailUrl : null;

    // 등록: 하나라도 입력하면 / 수정: 처음 값과 달라지면 "작성 중"
    const changed = (name) => values[name].trim() !== initialValues[name];
    const dirty = changed('title') || changed('instructorName') || changed('description') || !!thumbnail || removeExisting;
    useLeaveGuard(dirty, '작성 중인 강좌 정보가 있습니다. 이동하면 내용이 사라집니다. 이동하시겠습니까?');
    useEffect(() => {
        onDirtyChange(dirty);
    }, [dirty, onDirtyChange]);
    useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

    //썸네일 미리보기 URL (바뀌거나 사라질 때 메모리 해제)
    useEffect(() => {
        if (!thumbnail) {
            setPreviewUrl('');
            return undefined;
        }
        const url = URL.createObjectURL(thumbnail);
        setPreviewUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [thumbnail]);

    const setField = (name) => (event) => setValues((prev) => ({ ...prev, [name]: event.target.value }));

    const clearThumbnail = () => {
        setThumbnail(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const handleThumbnailChange = (event) => {
        setError('');
        const picked = event.target.files?.[0] || null;
        if (!picked) {
            setThumbnail(null);
            return;
        }
        if (!THUMB_EXT_REGEX.test(picked.name)) {
            setError('PNG, JPG, JPEG, WEBP 이미지만 업로드할 수 있습니다.');
            clearThumbnail();
            return;
        }
        if (picked.size > THUMB_MAX_MB * 1024 * 1024) {
            setError(`썸네일은 ${THUMB_MAX_MB}MB 이하의 이미지만 가능합니다.`);
            clearThumbnail();
            return;
        }
        setThumbnail(picked);
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        const title = values.title.trim();
        const instructorName = values.instructorName.trim();
        const description = values.description.trim();
        if (!title || !instructorName || !description) {
            setError('내용을 모두 입력해 주세요.');
            return;
        }

        const form = new FormData();
        form.append('title', title);
        form.append('instructorName', instructorName);
        form.append('description', description);
        if (thumbnail) form.append('thumbnail', thumbnail);
        else if (removeExisting) form.append('removeThumbnail', 'true');

        setSaving(true);
        setError('');
        try {
            const { data } = isEdit
                ? await client.put(`/admin/courses/${course.id}`, form)
                : await client.post('/admin/courses', form);
            onSaved(data.course);
        } catch (err) {
            setError(errorMessage(err, isEdit ? '강좌 정보를 수정하지 못했습니다.' : '강좌를 등록하지 못했습니다. 잠시 후 다시 시도해 주세요.'));
            setSaving(false);
        }
    };

    const fieldId = (name) => `${formId}-${name}`;
    const shownThumbnail = previewUrl || existingUrl;

    return (
        <form className={styles.createForm} onSubmit={handleSubmit} noValidate>
            <h2 className={styles.courseTitle}>{isEdit ? '강좌 정보 수정' : '새 강좌 등록'}</h2>

            <div className={styles.field}>
                <div className={styles.fieldHead}>
                    <label htmlFor={fieldId('title')}>강좌 제목</label>
                    <span className={styles.counter}>
                        {values.title.length}/{LIMITS.title}
                    </span>
                </div>
                <input
                    id={fieldId('title')}
                    className={styles.input}
                    value={values.title}
                    maxLength={LIMITS.title}
                    onChange={setField('title')}
                    autoFocus
                />
            </div>

            <div className={styles.field}>
                <div className={styles.fieldHead}>
                    <label htmlFor={fieldId('instructorName')}>강의자명</label>
                    <span className={styles.counter}>
                        {values.instructorName.length}/{LIMITS.instructorName}
                    </span>
                </div>
                <input
                    id={fieldId('instructorName')}
                    className={styles.input}
                    value={values.instructorName}
                    maxLength={LIMITS.instructorName}
                    onChange={setField('instructorName')}
                />
            </div>

            <div className={styles.field}>
                <div className={styles.fieldHead}>
                    <label htmlFor={fieldId('description')}>강좌 소개</label>
                    <span className={styles.counter}>
                        {values.description.length}/{LIMITS.description}
                    </span>
                </div>
                <textarea
                    id={fieldId('description')}
                    className={styles.textarea}
                    rows={6}
                    value={values.description}
                    maxLength={LIMITS.description}
                    onChange={setField('description')}
                />
            </div>

            <div className={styles.field}>
                <span className={styles.fieldLabel}>썸네일 (선택, PNG·JPG·WEBP, 최대 {THUMB_MAX_MB}MB)</span>
                <div className={styles.thumbRow}>
                    <div className={styles.thumbPreview}>
                        {shownThumbnail ? <img src={shownThumbnail} alt="썸네일 미리보기" /> : <ImagePlus size={28} aria-hidden="true" />}
                    </div>
                    <div className={styles.thumbControls}>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".png,.jpg,.jpeg,.webp"
                            onChange={handleThumbnailChange}
                            aria-label="썸네일 이미지 선택"
                        />
                        {thumbnail && (
                            <button type="button" className={styles.linkButton} onClick={clearThumbnail}>
                                {isEdit ? '새 이미지 선택 취소' : '썸네일 빼기'}
                            </button>
                        )}
                        {!thumbnail && existingUrl && (
                            <button type="button" className={styles.linkButton} onClick={() => setRemoveExisting(true)}>
                                현재 썸네일 제거
                            </button>
                        )}
                        {!thumbnail && removeExisting && (
                            <>
                                <span className={styles.thumbHint}>저장하면 썸네일이 제거됩니다.</span>
                                <button type="button" className={styles.linkButton} onClick={() => setRemoveExisting(false)}>
                                    제거 취소
                                </button>
                            </>
                        )}
                        {thumbnail && isEdit && course.thumbnailUrl && (
                            <span className={styles.thumbHint}>저장하면 기존 썸네일이 새 이미지로 바뀝니다.</span>
                        )}
                    </div>
                </div>
            </div>

            {error && (
                <p className={styles.errorText} role="alert">
                    {error}
                </p>
            )}

            <div className={styles.formActions}>
                <button type="button" className={styles.ghostButton} onClick={onCancel}>
                    취소
                </button>
                <button type="submit" className={styles.primaryButton} disabled={saving || (isEdit && !dirty)}>
                    {saving ? '저장 중' : isEdit ? '변경 저장' : '강좌 등록'}
                </button>
            </div>
        </form>
    );
}