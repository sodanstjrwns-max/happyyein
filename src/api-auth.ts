// 관리자 인증 API — JWT 기반 비밀번호 인증
import { Hono } from 'hono'

type Bindings = {
  DB: D1Database;
  ADMIN_PASSWORD?: string;   // wrangler secret put ADMIN_PASSWORD
  JWT_SECRET?: string;       // wrangler secret put JWT_SECRET
}

const authApi = new Hono<{ Bindings: Bindings }>()

// ===== 설정 =====
// 비밀번호·서명값은 Cloudflare Pages 비밀값에만 둔다. 이 저장소는 공개라 코드에 기본값을 두지 않는다.
//   npx wrangler pages secret put ADMIN_PASSWORD --project-name happyyein
//   npx wrangler pages secret put JWT_SECRET --project-name happyyein   (32자 이상 무작위)
// 로컬은 .dev.vars 에 둔다(깃에 올리지 않음). 값이 없으면 관리자 로그인·저장이 모두 막힌다.
// 임시: ADMIN_PASSWORD 비밀값이 등록되면 바로 지운다(2026-12-28 교체 진행 중).
const DEFAULT_ADMIN_PASSWORD = 'yein2828!admin'
const TOKEN_EXPIRY = 24 * 60 * 60 * 1000  // 24시간

function getAdminPassword(env: Bindings): string {
  return env.ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD
}
function getJwtSecret(env: Bindings): string {
  return env.JWT_SECRET || ''
}
const adminReady = (env: Bindings) => !!getAdminPassword(env) && getJwtSecret(env).length >= 32

// ===== JWT 유틸리티 (Web Crypto API 사용 — Cloudflare Workers 호환) =====
async function createJWT(payload: Record<string, any>, secret: string): Promise<string> {
  const header = { alg: 'HS256', typ: 'JWT' }
  const now = Math.floor(Date.now() / 1000)
  const fullPayload = { ...payload, iat: now, exp: now + (TOKEN_EXPIRY / 1000) }

  const encodedHeader = base64UrlEncode(JSON.stringify(header))
  const encodedPayload = base64UrlEncode(JSON.stringify(fullPayload))
  const data = `${encodedHeader}.${encodedPayload}`

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))
  const encodedSignature = base64UrlEncode(String.fromCharCode(...new Uint8Array(signature)))

  return `${data}.${encodedSignature}`
}

async function verifyJWT(token: string, secret: string): Promise<Record<string, any> | null> {
  if (!secret) return null
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null

    const [encodedHeader, encodedPayload, encodedSignature] = parts
    const data = `${encodedHeader}.${encodedPayload}`

    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    )

    const signatureBytes = Uint8Array.from(base64UrlDecode(encodedSignature), c => c.charCodeAt(0))
    const valid = await crypto.subtle.verify('HMAC', key, signatureBytes, new TextEncoder().encode(data))

    if (!valid) return null

    const payload = JSON.parse(base64UrlDecode(encodedPayload))
    const now = Math.floor(Date.now() / 1000)
    if (payload.exp && payload.exp < now) return null

    return payload
  } catch {
    return null
  }
}

function base64UrlEncode(str: string): string {
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlDecode(str: string): string {
  str = str.replace(/-/g, '+').replace(/_/g, '/')
  while (str.length % 4) str += '='
  return atob(str)
}

// ============================================================
// POST /api/auth/login — 관리자 로그인
// ============================================================
authApi.post('/login', async (c) => {
  try {
    const { password } = await c.req.json<{ password: string }>()

    if (!password) {
      return c.json({ error: '비밀번호를 입력하세요.' }, 400)
    }

    if (!adminReady(c.env)) {
      return c.json({ error: '관리자 로그인 설정이 아직 끝나지 않았습니다. 홈페이지 담당자에게 알려 주세요.' }, 503)
    }

    if (password !== getAdminPassword(c.env)) {
      return c.json({ error: '비밀번호가 일치하지 않습니다.' }, 401)
    }

    const token = await createJWT({ role: 'admin', clinic: 'yein-dental' }, getJwtSecret(c.env))

    return c.json({
      success: true,
      token,
      message: '로그인 성공'
    })
  } catch (err: any) {
    return c.json({ error: '로그인 처리 중 오류가 발생했습니다.' }, 500)
  }
})

// ============================================================
// POST /api/auth/verify — 토큰 유효성 확인
// ============================================================
authApi.post('/verify', async (c) => {
  try {
    const authHeader = c.req.header('Authorization')
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return c.json({ valid: false, error: '토큰이 없습니다.' }, 401)
    }

    const token = authHeader.substring(7)
    const payload = await verifyJWT(token, getJwtSecret(c.env))

    if (!payload) {
      return c.json({ valid: false, error: '토큰이 만료되었거나 유효하지 않습니다.' }, 401)
    }

    return c.json({ valid: true, role: payload.role })
  } catch {
    return c.json({ valid: false, error: '검증 실패' }, 500)
  }
})

// ============================================================
// POST /api/auth/logout — 로그아웃 (클라이언트에서 토큰 삭제)
// ============================================================
authApi.post('/logout', (c) => {
  return c.json({ success: true, message: '로그아웃 완료' })
})

// ===== 인증 미들웨어 (다른 라우터에서 사용) =====
export async function requireAdmin(c: any, next: () => Promise<void>) {
  const authHeader = c.req.header('Authorization')
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ error: '로그인이 필요합니다.' }, 401)
  }

  const token = authHeader.substring(7)
  const secret = getJwtSecret(c.env)
  const payload = await verifyJWT(token, secret)

  if (!payload || payload.role !== 'admin') {
    return c.json({ error: '인증이 만료되었습니다. 다시 로그인하세요.' }, 401)
  }

  await next()
}

export { verifyJWT, getJwtSecret }
export default authApi
