import axios from 'axios';

const client = axios.create({
  baseURL: '/api',
  withCredentials: true,
});

client.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const config = error.config || {};
    const url = config.url || '';
    const pathname = window.location.pathname;

    const shouldSkip =
      config.skipAuthRedirect ||
      url.includes('/auth/login') ||
      pathname === '/login' ||
      pathname === '/signup';

    if (status === 401 && !shouldSkip) {
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

export default client;