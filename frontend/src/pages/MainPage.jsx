import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PlayCircle, Search, Star, Users } from 'lucide-react';
import client from '../api/client';
import PopupModal from '../components/PopupModal';
import styles from './MainPage.module.css';

const PAGE_LIMIT = 8;

export default function MainPage() {
  const [courses, setCourses] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [page, setPage] = useState(1);

  const [searchTypeInput, setSearchTypeInput] = useState('title');
  const [keywordInput, setKeywordInput] = useState('');

  const [appliedSearchType, setAppliedSearchType] = useState('title');
  const [appliedKeyword, setAppliedKeyword] = useState('');
  const [sort, setSort] = useState('latest');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function fetchCourses() {
      setLoading(true);
      setError('');
      try {
        const { data } = await client.get('/courses', {
          params: {
            page,
            limit: PAGE_LIMIT,
            searchType: appliedSearchType,
            keyword: appliedKeyword,
            sort,
          },
          skipAuthRedirect: true,
        });
        if (!active) return;
        setCourses(data.items || []);
        setTotalCount(Number(data.totalCount || 0));
        setTotalPages(Number(data.totalPages || 0));
      } catch (err) {
        if (!active) return;
        setError(err.response?.data?.error || '강좌 목록을 불러오지 못했습니다.');
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchCourses();
    return () => {
      active = false;
    };
  }, [page, appliedSearchType, appliedKeyword, sort]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setAppliedSearchType(searchTypeInput);
    setAppliedKeyword(keywordInput.trim());
    setPage(1);
  };

  const handleResetSearch = () => {
    setSearchTypeInput('title');
    setKeywordInput('');
    setAppliedSearchType('title');
    setAppliedKeyword('');
    setPage(1);
  };

  const handleSortChange = (nextSort) => {
    if (nextSort === sort) return;
    setSort(nextSort);
    setPage(1);
  };

  const pageNumbers = Array.from({ length: totalPages }, (_, idx) => idx + 1);

  return (
    <div className={styles.page}>
      <PopupModal />

      <section className={styles.hero}>
        <div className={styles.heroInner}>
          <h1 className={styles.heroTitle}>전체 강좌</h1>
          <p className={styles.heroSubtitle}>
            주차별 동영상 강의와 실습 자료로 체계적으로 학습하세요.
          </p>

          <form onSubmit={handleSearchSubmit} className={styles.searchBar}>
            <select
              aria-label="검색 기준"
              className={styles.select}
              value={searchTypeInput}
              onChange={(e) => setSearchTypeInput(e.target.value)}
            >
              <option value="title">강의 제목</option>
              <option value="instructor">강의자명</option>
            </select>

            <input
              type="text"
              className={styles.searchInput}
              value={keywordInput}
              onChange={(e) => setKeywordInput(e.target.value)}
              placeholder={
                searchTypeInput === 'title'
                  ? '강의 제목으로 검색하세요'
                  : '강의자명으로 검색하세요'
              }
            />

            <button type="submit" className={styles.searchBtn}>
              <Search size={16} />
              <span>검색</span>
            </button>

            {appliedKeyword && (
              <button
                type="button"
                className={styles.resetBtn}
                onClick={handleResetSearch}
              >
                초기화
              </button>
            )}
          </form>
        </div>
      </section>

      <div className={styles.container}>
        <div className={styles.toolbar}>
          <div className={styles.resultMeta}>
            총 <strong className={styles.countText}>{totalCount}</strong>개의 강좌
            {appliedKeyword && (
              <span className={styles.keywordBadge}>
                {appliedSearchType === 'title' ? '제목' : '강의자'}: &ldquo;{appliedKeyword}&rdquo;
              </span>
            )}
          </div>

          <div className={styles.sortTabs} role="tablist" aria-label="정렬 기준">
            <button
              type="button"
              role="tab"
              aria-selected={sort === 'latest'}
              className={`${styles.sortTab} ${sort === 'latest' ? styles.sortTabActive : ''}`}
              onClick={() => handleSortChange('latest')}
            >
              최신순
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sort === 'rating'}
              className={`${styles.sortTab} ${sort === 'rating' ? styles.sortTabActive : ''}`}
              onClick={() => handleSortChange('rating')}
            >
              평점순
            </button>
          </div>
        </div>

        {error && <div className={styles.errorBox}>{error}</div>}

        {loading ? (
          <div className={styles.stateBox}>강좌 목록을 불러오는 중입니다...</div>
        ) : courses.length === 0 ? (
          <div className={styles.stateBox}>조건에 맞는 강좌가 없습니다.</div>
        ) : (
          <div className={styles.grid}>
            {courses.map((course) => (
              <Link
                key={course.id}
                to={`/courses/${course.id}`}
                className={styles.card}
              >
                <div className={styles.thumbWrap}>
                  {course.thumbnailUrl ? (
                    <img
                      src={course.thumbnailUrl}
                      alt={course.title}
                      className={styles.thumbImg}
                    />
                  ) : (
                    <div className={styles.thumbFallback}>
                      <PlayCircle size={36} />
                    </div>
                  )}
                </div>

                <div className={styles.cardBody}>
                  <h2 className={styles.cardTitle}>{course.title}</h2>
                  <p className={styles.instructor}>{course.instructorName}</p>

                  <div className={styles.cardMeta}>
                    <span className={styles.rating}>
                      <Star size={14} className={styles.starIcon} />
                      {course.avgRating !== null ? (
                        <>
                          <strong className={styles.ratingValue}>
                            {course.avgRating.toFixed(1)}
                          </strong>
                          <span className={styles.reviewCount}>
                            ({course.reviewCount})
                          </span>
                        </>
                      ) : (
                        <span className={styles.noRating}>평점 없음</span>
                      )}
                    </span>

                    <span className={styles.students}>
                      <Users size={14} />
                      <span>{course.studentCount}명</span>
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}

        {!loading && totalPages > 1 && (
          <nav className={styles.pagination} aria-label="강좌 페이지 네비게이션">
            <button
              type="button"
              className={styles.pageBtn}
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              이전
            </button>

            {pageNumbers.map((num) => (
              <button
                key={num}
                type="button"
                className={`${styles.pageBtn} ${num === page ? styles.pageBtnActive : ''}`}
                aria-current={num === page ? 'page' : undefined}
                onClick={() => setPage(num)}
              >
                {num}
              </button>
            ))}

            <button
              type="button"
              className={styles.pageBtn}
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              다음
            </button>
          </nav>
        )}
      </div>
    </div>
  );
}