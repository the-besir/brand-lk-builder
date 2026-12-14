import { createBff } from '@the-besir/web/bff';

/** server API 중계. 토큰은 lk_admin_* httpOnly 쿠키에 둔다(packages/web/src/bff.ts) */
export const { GET, POST, PUT, PATCH, DELETE } = createBff({
  cookie: 'lk_admin',
  loginPath: 'auth/login',
});
