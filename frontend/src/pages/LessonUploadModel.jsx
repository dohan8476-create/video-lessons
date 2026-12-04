import { useEffect, useId, useRef, useState } from 'react';
import { FileArchive, PlayCircle, Upload, X } from 'lucide-react';
import client from '../api/client';
import useLeaveGuard from '../hooks/useLeaveGuard';
import styles from './LessonUploadModel.module.css';

const MAX_TITLE = 200;
const MAX_FILE_MB = 490; // 백엔드 upload.js 기본 제한과 같음 (Nginx는 500M)
const TYPE_INFO = {
    VIDEO: { label: '동영상', ext: '.mp4', hint: '.mp4 동영상 파일' },
    MATERIAL: { label: '자료', ext: '.zip', hint: '.zip 압축파일' },
};

function errorMessage(err, fallback) {
    return err.response?.data?.error || fallback;
}

function formatBytes(bytes) {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
    return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

// 파일명에서 확장자를 뺀 부분 (제목 자동 입력용)
function baseName(fileName) {
    const dot = fileName.lastIndexOf('.');
    return dot > 0 ? fileName.slice(0, dot) : fileName;
}

export default function LessonUploadModal({ target, onUploaded, onClose }) {
    const isCreate = target.mode === 'create';
    const formId = useId();

    const [title, setTitle] = useState(isCreate ? '' : target.lesson.title);
    const [type, setType] = useState(isCreate ? 'VIDEO' : 'MATERIAL');
    const [file, setFile] = useState(null);
    const [error, setError] = useState('');
    const [uploading, setUploading] = useState(false);
    const [progress, setProgress] = useState(0);

    const fileInputRef = useRef(null);
    const abortRef = useRef(null);

    const info = TYPE_INFO[type];

    // 업로드 중 새로고침·페이지 이동 경고 (이동하면 업로드가 끊김)
    useLeaveGuard(uploading, '파일을 업로드하는 중입니다. 이동하면 업로드가 취소됩니다. 이동하시겠습니까?');

    // Esc로 닫기 (업로드 중에는 막음)
    useEffect(() => {
        const handleKeyDown = (event) => {
            if (event.key === 'Escape' && !uploading) onClose();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [uploading, onClose]);

    // 창이 닫힐 때 진행 중인 업로드가 있으면 중단
    useEffect(() => () => abortRef.current?.abort(), []);

    const resetFile = () => {
        setFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const handleTypeChange = (nextType) => {
        setType(nextType);
        setError('');
        resetFile(); // 유형이 바뀌면 허용 확장자도 바뀌므로 고른 파일을 비움
    };

    const handleFileChange = (event) => {
        setError('');
        const picked = event.target.files?.[0] || null;
        if (!picked) {
            setFile(null);
            return;
        }
        if (!picked.name.toLowerCase().endsWith(info.ext)) {
            setError(`${info.label} 세션은 ${info.hint}만 업로드할 수 있습니다.`);
            resetFile();
            return;
        }
        if (picked.size > MAX_FILE_MB * 1024 * 1024) {
            setError(`파일이 너무 큽니다. ${MAX_FILE_MB}MB 이하의 파일을 선택해 주세요.`);
            resetFile();
            return;
        }
        setFile(picked);
        // 새 세션의 제목이 비어 있으면 파일명으로 채움 (수정 가능)
        if (isCreate && !title.trim()) setTitle(baseName(picked.name).slice(0, MAX_TITLE));
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        const trimmedTitle = title.trim();
        if (isCreate && !trimmedTitle) {
            setError('세션 제목을 입력해 주세요.');
            return;
        }
        if (!file) {
            setError('업로드할 파일을 선택해 주세요.');
            return;
        }

        // 텍스트 필드를 먼저, 파일을 마지막에 추가 (Content-Type은 axios가 boundary와 함께 자동 설정)
        const form = new FormData();
        if (trimmedTitle) form.append('title', trimmedTitle);
        if (isCreate) form.append('type', type);
        form.append('file', file);

        const controller = new AbortController();
        abortRef.current = controller;
        setUploading(true);
        setProgress(0);
        setError('');
        try {
            await client.request({
                method: isCreate ? 'post' : 'put',
                url: isCreate ? `/admin/sections/${target.section.id}/lessons` : `/admin/lessons/${target.lesson.id}/material`,
                data: form,
                signal: controller.signal,
                onUploadProgress: (e) => {
                    if (e.total) setProgress(Math.round((e.loaded / e.total) * 100));
                },
            });
            abortRef.current = null;
            onUploaded(isCreate ? `"${trimmedTitle}" 세션을 업로드했습니다.` : '자료 파일을 교체했습니다.');
        } catch (err) {
            abortRef.current = null;
            setUploading(false);
            if (err.code === 'ERR_CANCELED') {
                setError('업로드를 취소했습니다.');
            } else {
                setError(errorMessage(err, '업로드에 실패했습니다. 잠시 후 다시 시도해 주세요.'));
            }
        }
    };

    const handleCancel = () => {
        if (uploading) {
            if (window.confirm('업로드를 취소하시겠습니까?')) abortRef.current?.abort();
            return;
        }
        onClose();
    };

    const heading = isCreate ? `세션 추가 · ${target.section.title}` : `자료 교체 · ${target.lesson.title}`;

    return (
        <div className={styles.backdrop}>
            <div className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby={`${formId}-heading`}>
                <div className={styles.head}>
                    <h2 id={`${formId}-heading`} className={styles.heading}>
                        {heading}
                    </h2>
                    <button type="button" className={styles.iconButton} onClick={handleCancel} aria-label="닫기">
                        <X size={18} aria-hidden="true" />
                    </button>
                </div>

                <form className={styles.form} onSubmit={handleSubmit} noValidate>
                    {isCreate && (
                        <div className={styles.field}>
                            <span className={styles.label}>유형</span>
                            <div className={styles.typeGroup} role="radiogroup" aria-label="세션 유형">
                                {Object.entries(TYPE_INFO).map(([value, item]) => (
                                    <label key={value} className={`${styles.typeOption} ${type === value ? styles.typeActive : ''}`}>
                                        <input
                                            type="radio"
                                            name={`${formId}-type`}
                                            value={value}
                                            checked={type === value}
                                            onChange={() => handleTypeChange(value)}
                                            disabled={uploading}
                                            className={styles.srOnly}
                                        />
                                        {value === 'VIDEO' ? <PlayCircle size={16} aria-hidden="true" /> : <FileArchive size={16} aria-hidden="true" />}
                                        {item.label} ({item.ext})
                                    </label>
                                ))}
                            </div>
                        </div>
                    )}

                    <div className={styles.field}>
                        <label htmlFor={`${formId}-title`} className={styles.label}>
                            {isCreate ? '세션 제목' : '세션 제목 (비우면 기존 제목 유지)'}
                        </label>
                        <input
                            id={`${formId}-title`}
                            className={styles.input}
                            value={title}
                            maxLength={MAX_TITLE}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder={isCreate ? '파일을 고르면 파일명으로 자동 입력됩니다.' : target.lesson.title}
                            disabled={uploading}
                            autoFocus
                        />
                    </div>

                    <div className={styles.field}>
                        <label htmlFor={`${formId}-file`} className={styles.label}>
                            파일 ({info.hint}, 최대 {MAX_FILE_MB}MB)
                        </label>
                        <input
                            id={`${formId}-file`}
                            ref={fileInputRef}
                            type="file"
                            accept={info.ext}
                            className={styles.fileInput}
                            onChange={handleFileChange}
                            disabled={uploading}
                        />
                        {file && (
                            <p className={styles.fileInfo}>
                                {file.name} · {formatBytes(file.size)}
                            </p>
                        )}
                        {!isCreate && (
                            <p className={styles.hint}>현재 파일: {target.lesson.originalFilename}. 교체하면 기존 파일은 삭제됩니다.</p>
                        )}
                    </div>

                    {uploading && (
                        <div className={styles.progressBox}>
                            <div
                                className={styles.progressTrack}
                                role="progressbar"
                                aria-label="업로드 진행률"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={progress}
                            >
                                <div className={styles.progressBar} style={{ width: `${progress}%` }} />
                            </div>
                            <span className={styles.progressText}>
                {progress < 100 ? `업로드 중 ${progress}%` : '서버에서 저장하는 중입니다...'}
              </span>
                        </div>
                    )}

                    {error && (
                        <p className={styles.error} role="alert">
                            {error}
                        </p>
                    )}

                    <div className={styles.actions}>
                        <button type="button" className={styles.ghostButton} onClick={handleCancel}>
                            {uploading ? '업로드 취소' : '닫기'}
                        </button>
                        <button type="submit" className={styles.primaryButton} disabled={uploading || !file}>
                            <Upload size={15} aria-hidden="true" />
                            {uploading ? '업로드 중' : isCreate ? '업로드' : '교체'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}