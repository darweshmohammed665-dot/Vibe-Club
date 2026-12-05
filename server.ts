import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const portalDir = path.resolve(__dirname, 'second-team-club-portal');
const distDir = path.resolve(__dirname, 'dist');
const staticDir = fs.existsSync(portalDir) ? portalDir : distDir;

// Short-lived CSRF state store for OAuth flows (avoids cross-origin iframe cookie blocks)
const oauthStates = new Map<string, { provider: string; createdAt: number }>();

function createOAuthState(provider: string): string {
  const now = Date.now();
  for (const [key, val] of oauthStates.entries()) {
    if (now - val.createdAt > 10 * 60 * 1000) {
      oauthStates.delete(key);
    }
  }
  const state = crypto.randomBytes(24).toString('hex');
  oauthStates.set(state, { provider, createdAt: now });
  return state;
}

function consumeOAuthState(state: string | undefined, expectedProvider: string): boolean {
  if (!state) return false;
  const entry = oauthStates.get(state);
  if (!entry) return false;
  oauthStates.delete(state);
  if (entry.provider !== expectedProvider) return false;
  return Date.now() - entry.createdAt <= 10 * 60 * 1000;
}

function getBaseUrl(): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  return configured || `http://localhost:${PORT}`;
}

function sendPopupResult(
  res: express.Response,
  payload:
    | { type: 'OAUTH_AUTH_SUCCESS'; provider: string; profile: { name: string; email: string; providerId: string } }
    | { type: 'OAUTH_AUTH_ERROR'; provider: string; message: string }
) {
  const serialized = JSON.stringify(payload).replace(/</g, '\\u003c');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
  <head><meta charset="utf-8" /><title>إتمام تسجيل الدخول</title></head>
  <body style="font-family: sans-serif; text-align: center; padding: 2rem;">
    <p>${payload.type === 'OAUTH_AUTH_SUCCESS' ? 'تم تسجيل الدخول بنجاح، جاري إغلاق النافذة...' : 'تعذر إتمام تسجيل الدخول.'}</p>
    <script>
      (function() {
        var data = ${serialized};
        if (window.opener) {
          window.opener.postMessage(data, '*');
          window.close();
        } else {
          window.location.href = '/login.html';
        }
      })();
    </script>
  </body>
</html>`);
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

async function verifyAppleIdToken(idToken: string, clientId: string): Promise<{ sub: string; email?: string }> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('صيغة رمز Apple غير صالحة.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf8'));
  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8'));

  const jwksResp = await fetch('https://appleid.apple.com/auth/keys');
  if (!jwksResp.ok) {
    throw new Error('تعذر التحقق من مفاتيح Apple.');
  }
  const jwks = (await jwksResp.json()) as { keys?: Array<Record<string, string>> };
  const matchingKey = jwks.keys?.find((k) => k.kid === header.kid);
  if (!matchingKey) {
    throw new Error('لم يتم العثور على مفتاح التوقيع المطابق من Apple.');
  }

  const publicKey = crypto.createPublicKey({ key: matchingKey, format: 'jwk' });
  const verified = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`),
    publicKey,
    decodeBase64Url(sigB64)
  );
  if (!verified) {
    throw new Error('فشل التحقق من توقيع Apple ID Token.');
  }
  if (payload.iss !== 'https://appleid.apple.com') {
    throw new Error('مصدر الرمز غير صالح.');
  }
  if (payload.aud !== clientId) {
    throw new Error('معرف التطبيق غير مطابق لـ APPLE_CLIENT_ID.');
  }
  if (typeof payload.exp === 'number' && payload.exp * 1000 < Date.now()) {
    throw new Error('انتهت صلاحية رمز التحقق من Apple.');
  }
  return payload;
}

// Provider configuration status endpoint
app.get('/api/auth/providers', (_req, res) => {
  res.json({
    google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    apple: Boolean(process.env.APPLE_CLIENT_ID)
  });
});

// 1. Google OAuth URL endpoint
app.get('/api/auth/google/url', (_req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const baseUrl = getBaseUrl();
  const redirectUri = `${baseUrl}/auth/google/callback`;

  if (!clientId || !clientSecret) {
    res.status(503).json({
      configured: false,
      redirectUri,
      error:
        'تسجيل الدخول عبر Google غير مفعّل بعد. يرجى إضافة GOOGLE_CLIENT_ID وGOOGLE_CLIENT_SECRET في إعدادات البيئة (Secrets).'
    });
    return;
  }

  const state = createOAuthState('google');
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'online',
    prompt: 'select_account',
    state
  });

  res.json({
    configured: true,
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  });
});

// 2. Google OAuth Callback
app.get(['/auth/google/callback', '/auth/google/callback/'], async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';

  if (!code || !consumeOAuthState(state, 'google')) {
    sendPopupResult(res, {
      type: 'OAUTH_AUTH_ERROR',
      provider: 'google',
      message: 'تعذر التحقق من جلسة Google OAuth. يرجى المحاولة مرة أخرى.'
    });
    return;
  }

  const clientId = process.env.GOOGLE_CLIENT_ID || '';
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';
  const redirectUri = `${getBaseUrl()}/auth/google/callback`;

  try {
    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      })
    });

    if (!tokenResp.ok) {
      throw new Error('فشل استبدال رمز التحقق من Google.');
    }

    const tokenData = (await tokenResp.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      throw new Error('لم يتم استلام access_token من Google.');
    }

    const userResp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    });
    if (!userResp.ok) {
      throw new Error('فشل جلب بيانات الحساب من Google.');
    }

    const userInfo = (await userResp.json()) as { sub?: string; name?: string; email?: string };
    if (!userInfo.email) {
      throw new Error('لم يوفّر حساب Google بريداً إلكترونياً.');
    }

    sendPopupResult(res, {
      type: 'OAUTH_AUTH_SUCCESS',
      provider: 'google',
      profile: {
        providerId: userInfo.sub || userInfo.email,
        name: userInfo.name || userInfo.email.split('@')[0],
        email: userInfo.email
      }
    });
  } catch (err) {
    sendPopupResult(res, {
      type: 'OAUTH_AUTH_ERROR',
      provider: 'google',
      message: err instanceof Error ? err.message : 'حدث خطأ أثناء تسجيل الدخول عبر Google.'
    });
  }
});

// 3. Apple OAuth URL endpoint
app.get('/api/auth/apple/url', (_req, res) => {
  const clientId = process.env.APPLE_CLIENT_ID;
  const baseUrl = getBaseUrl();
  const redirectUri = `${baseUrl}/auth/apple/callback`;

  if (!clientId) {
    res.status(503).json({
      configured: false,
      redirectUri,
      error:
        'تسجيل الدخول عبر Apple غير مفعّل بعد. يرجى إضافة APPLE_CLIENT_ID في إعدادات البيئة (Secrets).'
    });
    return;
  }

  const state = createOAuthState('apple');
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code id_token',
    response_mode: 'form_post',
    scope: 'name email',
    state
  });

  res.json({
    configured: true,
    url: `https://appleid.apple.com/auth/authorize?${params.toString()}`
  });
});

// 4. Apple OAuth Callback (form_post or query)
async function handleAppleCallback(req: express.Request, res: express.Response) {
  const body = (req.body || {}) as Record<string, string>;
  const idToken = body.id_token || (typeof req.query.id_token === 'string' ? req.query.id_token : '');
  const state = body.state || (typeof req.query.state === 'string' ? req.query.state : '');
  const userRaw = body.user;

  if (!idToken || !consumeOAuthState(state, 'apple')) {
    sendPopupResult(res, {
      type: 'OAUTH_AUTH_ERROR',
      provider: 'apple',
      message: 'تعذر التحقق من جلسة Apple Sign In. يرجى المحاولة مرة أخرى.'
    });
    return;
  }

  const clientId = process.env.APPLE_CLIENT_ID || '';
  try {
    const claims = await verifyAppleIdToken(idToken, clientId);
    let fullName = '';
    if (userRaw) {
      try {
        const parsedUser = JSON.parse(userRaw) as { name?: { firstName?: string; lastName?: string } };
        const first = parsedUser.name?.firstName || '';
        const last = parsedUser.name?.lastName || '';
        fullName = `${first} ${last}`.trim();
      } catch {
        fullName = '';
      }
    }

    const email = claims.email || `${claims.sub}@privaterelay.appleid.com`;
    sendPopupResult(res, {
      type: 'OAUTH_AUTH_SUCCESS',
      provider: 'apple',
      profile: {
        providerId: claims.sub,
        name: fullName || email.split('@')[0],
        email
      }
    });
  } catch (err) {
    sendPopupResult(res, {
      type: 'OAUTH_AUTH_ERROR',
      provider: 'apple',
      message: err instanceof Error ? err.message : 'حدث خطأ أثناء تسجيل الدخول عبر Apple.'
    });
  }
}

app.post(['/auth/apple/callback', '/auth/apple/callback/'], handleAppleCallback);
app.get(['/auth/apple/callback', '/auth/apple/callback/'], handleAppleCallback);

// Serve static club portal
app.use(express.static(staticDir, { extensions: ['html'] }));

app.get('/', (_req, res) => {
  res.sendFile(path.join(staticDir, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Club portal static server running on http://0.0.0.0:${PORT}`);
});
