import dotenv from 'dotenv';
dotenv.config({ path: new URL('../.env', import.meta.url) });

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { createClient } from '@supabase/supabase-js';
import sanitizeHtml from 'sanitize-html';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
const port = process.env.PORT || 4000;
const configured = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

// Service-role client for DB/storage/admin operations ONLY.
// Never call signInWithPassword/refreshSession on `db` because supabase-js stores
// user sessions in-memory on the client instance and overrides the service_role JWT.
const db = configured
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  : null;

const createAuthClient = () =>
  createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", 'https:', "'unsafe-inline'"],
        fontSrc: ["'self'", 'https:', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: ["'self'", 'https:'],
      },
    },
  })
);
const allowedOrigins = new Set([
  process.env.FRONTEND_URL || 'http://localhost:5173',
  process.env.RENDER_EXTERNAL_URL,
  process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : null,
  process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null,
  process.env.VERCEL_BRANCH_URL ? `https://${process.env.VERCEL_BRANCH_URL}` : null,
  process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : null,
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
  'http://localhost:5175',
  'http://127.0.0.1:5175',
].filter(Boolean));
app.use(
  cors((req, callback) => {
    const origin = req.headers.origin;
    const host = req.headers.host;
    const sameHost =
      origin &&
      host &&
      (origin === `https://${host}` || origin === `http://${host}`);
    const allow = !origin || sameHost || allowedOrigins.has(origin);
    callback(null, { origin: allow });
  })
);
app.use(express.json({ limit: '8mb' }));
app.use(morgan('tiny'));

const fail = (res, status, message) => res.status(status).json({ error: message });

app.use((req, res, next) => {
  if (!configured && req.path !== '/api/health') {
    return fail(
      res,
      503,
      'Supabase is not configured. Copy .env.example to .env and add your project credentials.'
    );
  }
  next();
});

app.get('/api/health', (_req, res) => res.json({ ok: true, configured }));

async function resolveUserFromToken(token) {
  if (!token || !db) return null;
  const authClient = createAuthClient();
  const { data, error } = await authClient.auth.getUser(token);
  if (error || !data?.user) return null;
  const { data: profile, error: profileError } = await db
    .from('users')
    .select('*')
    .eq('id', data.user.id)
    .maybeSingle();
  if (profileError || !profile) return null;
  return { profile, authUser: data.user };
}

async function auth(req, res, next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '').trim();
  if (!token) return fail(res, 401, 'Please sign in to continue.');
  const authClient = createAuthClient();
  const { data, error } = await authClient.auth.getUser(token);
  if (error || !data?.user) {
    return fail(res, 401, 'Your session has expired. Please sign in again.');
  }
  const { data: profile, error: profileError } = await db
    .from('users')
    .select('*')
    .eq('id', data.user.id)
    .maybeSingle();
  if (profileError || !profile || profile.account_status !== 'active') {
    return fail(res, 403, 'This account is inactive or unavailable.');
  }
  req.user = profile;
  req.authUser = data.user;
  req.token = token;
  next();
}

const roles = (...allowed) => (req, res, next) =>
  allowed.includes(req.user?.role)
    ? next()
    : fail(res, 403, 'You do not have permission to perform this action.');

const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch((e) => {
    console.error(e);
    const code = e?.cause?.code || e?.code || '';
    if (
      e?.message === 'fetch failed' ||
      ['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT'].includes(code)
    ) {
      return fail(
        res,
        503,
        'Could not reach Supabase. Check your internet connection and project settings, then try again.'
      );
    }
    fail(res, 500, 'Something went wrong. Please try again.');
  });

async function log(user_id, action, entity_type, entity_id, details = {}) {
  await db.from('activity_logs').insert({ user_id, action, entity_type, entity_id, details });
}

async function notify(user_id, title, message, type = 'activity') {
  if (user_id) {
    await db.from('notifications').insert({ user_id, title, message, type });
  }
}

const sanitizePostHtml = (html) =>
  sanitizeHtml(html, {
    allowedTags: [
      ...sanitizeHtml.defaults.allowedTags,
      'img',
      'h1',
      'h2',
      'h3',
      'u',
      'figure',
      'figcaption',
    ],
    allowedAttributes: {
      ...sanitizeHtml.defaults.allowedAttributes,
      a: ['href', 'name', 'target', 'rel'],
      img: ['src', 'alt', 'title', 'width', 'height'],
      '*': ['class'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
  });

const postSelect =
  '*,categories(id,name,slug),users!posts_author_id_fkey(id,name,username,profile_image,bio),post_tags(tags(id,name,slug))';

let publishingDue = false;
async function publishDueScheduledPosts() {
  if (!db || publishingDue) return;
  publishingDue = true;
  try {
    const nowIso = new Date().toISOString();
    const { data } = await db
      .from('posts')
      .select('id,title,author_id,scheduled_at')
      .eq('status', 'scheduled')
      .lte('scheduled_at', nowIso);
    for (const post of data || []) {
      const { data: updated } = await db
        .from('posts')
        .update({
          status: 'published',
          published_at: new Date().toISOString(),
          scheduled_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', post.id)
        .eq('status', 'scheduled')
        .select('id')
        .maybeSingle();
      if (updated) {
        await notify(post.author_id, 'Post published', `“${post.title}” is now live.`, 'post');
        await log(post.author_id, 'scheduled_post_published', 'post', post.id);
      }
    }
  } catch (e) {
    console.error('Scheduled publisher error:', e);
  } finally {
    publishingDue = false;
  }
}

// ==================== AUTHENTICATION ====================

app.post(
  '/api/auth/register',
  wrap(async (req, res) => {
    const name = String(req.body.name || '').trim();
    const username = String(req.body.username || '').trim().toLowerCase();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const confirm = req.body.confirm ?? req.body.confirmPassword ?? req.body.confirm_password;
    const role = String(req.body.role || 'reader').trim().toLowerCase();

    if (!name || name.length > 80) {
      return fail(res, 400, 'Full name is required (up to 80 characters).');
    }
    if (!/^[a-z0-9_-]{3,24}$/.test(username)) {
      return fail(
        res,
        400,
        'Username must be 3–24 characters using letters, numbers, underscores, or hyphens.'
      );
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fail(res, 400, 'Enter a valid email address.');
    }
    if (!['reader', 'author'].includes(role)) {
      return fail(res, 403, 'Registration is only permitted for Reader or Author accounts.');
    }
    if (password.length < 6) {
      return fail(res, 400, 'Password must be at least 6 characters long.');
    }
    if (confirm !== undefined && password !== String(confirm)) {
      return fail(res, 400, 'Password and confirm password do not match.');
    }

    const [byName, byEmail] = await Promise.all([
      db.from('users').select('id').eq('username', username).maybeSingle(),
      db.from('users').select('id').eq('email', email).maybeSingle(),
    ]);
    if (byName.error) throw byName.error;
    if (byEmail.error) throw byEmail.error;
    if (byName.data) return fail(res, 409, 'That username is already in use.');
    if (byEmail.data) return fail(res, 409, 'That email address is already registered.');

    const { data, error } = await db.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name, username, role },
    });
    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (msg.includes('already')) {
        return fail(res, 409, 'That email address is already registered.');
      }
      return fail(res, 400, error.message || 'Could not create account. Check the details and try again.');
    }

    const { data: profile, error: pe } = await db
      .from('users')
      .insert({
        id: data.user.id,
        name,
        username,
        email,
        role,
        account_status: 'active',
      })
      .select()
      .single();

    if (pe) {
      await db.auth.admin.deleteUser(data.user.id).catch(() => {});
      if (pe.code === '23505') {
        return fail(
          res,
          409,
          pe.message.includes('email')
            ? 'That email address is already registered.'
            : 'That username is already in use.'
        );
      }
      throw pe;
    }

    await log(profile.id, 'registered', 'user', profile.id, { role });
    await notify(profile.id, 'Welcome to Ink & Ideas', 'Your account is ready.', 'account');
    res.status(201).json({ user: profile, message: 'Account created successfully.' });
  })
);

app.post(
  '/api/auth/login',
  wrap(async (req, res) => {
    const rawIdentity = req.body.identity ?? req.body.email ?? req.body.username ?? '';
    const identity = String(rawIdentity).trim();
    const password = String(req.body.password || '');
    if (!identity || !password) {
      return fail(res, 400, 'Enter your email or username and password.');
    }

    const normalized = identity.toLowerCase();
    let profileRes = await db.from('users').select('*').eq('email', normalized).maybeSingle();
    if (profileRes.error) throw profileRes.error;
    if (!profileRes.data) {
      profileRes = await db.from('users').select('*').eq('username', normalized).maybeSingle();
      if (profileRes.error) throw profileRes.error;
    }

    const profile = profileRes.data;
    if (!profile) {
      return fail(res, 401, 'Email/username or password is incorrect.');
    }
    if (profile.account_status !== 'active') {
      return fail(res, 403, 'This account is inactive. Contact an administrator.');
    }

    const authClient = createAuthClient();
    const { data, error } = await authClient.auth.signInWithPassword({
      email: profile.email,
      password,
    });
    if (error || !data?.session?.access_token) {
      return fail(res, 401, 'Email/username or password is incorrect.');
    }

    await log(profile.id, 'login', 'user', profile.id, { role: profile.role });
    res.json({ user: profile, session: data.session });
  })
);

app.post(
  '/api/auth/refresh',
  wrap(async (req, res) => {
    const refresh_token = String(req.body.refresh_token || '').trim();
    if (!refresh_token) return fail(res, 401, 'Refresh token required.');

    const authClient = createAuthClient();
    const { data, error } = await authClient.auth.refreshSession({ refresh_token });
    if (error || !data?.session?.access_token || !data?.user) {
      return fail(res, 401, 'Your session has expired. Please sign in again.');
    }

    const { data: profile, error: pe } = await db
      .from('users')
      .select('*')
      .eq('id', data.user.id)
      .maybeSingle();
    if (pe || !profile || profile.account_status !== 'active') {
      return fail(res, 403, 'This account is inactive or unavailable.');
    }

    res.json({ user: profile, session: data.session });
  })
);

app.post(
  '/api/auth/logout',
  auth,
  wrap(async (req, res) => {
    await db.auth.admin.signOut(req.token).catch(() => {});
    await log(req.user.id, 'logout', 'user', req.user.id);
    res.json({ ok: true });
  })
);

// ==================== PUBLIC DISCOVERY ====================

app.get(
  '/api/categories',
  wrap(async (_req, res) => {
    const { data, error } = await db.from('categories').select('*').order('name');
    if (error) throw error;
    res.json(data);
  })
);

app.get(
  '/api/tags',
  wrap(async (_req, res) => {
    const { data, error } = await db.from('tags').select('*').order('name');
    if (error) throw error;
    res.json(data);
  })
);

app.get(
  '/api/posts',
  wrap(async (req, res) => {
    await publishDueScheduledPosts();
    const { q = '', category, tag, author, sort = 'latest' } = req.query;
    const requestedPage = Number.parseInt(req.query.page || '1', 10);
    const requestedLimit = Number.parseInt(req.query.limit || '9', 10);
    const page = Number.isFinite(requestedPage) ? Math.max(1, requestedPage) : 1;
    const limit = Number.isFinite(requestedLimit) ? Math.min(30, Math.max(1, requestedLimit)) : 9;

    if (!['latest', 'oldest', 'most-viewed', 'most-commented'].includes(sort)) {
      return fail(res, 400, 'Choose a valid sort order.');
    }
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (category && !uuid.test(category)) return fail(res, 400, 'Choose a valid category.');
    if (author && !uuid.test(author)) return fail(res, 400, 'Choose a valid author.');
    if (tag && !/^[a-z0-9-]{1,80}$/.test(tag)) return fail(res, 400, 'Choose a valid tag.');

    let selection = postSelect;
    if (tag) {
      selection = selection.replace(
        'post_tags(tags(id,name,slug))',
        'post_tags!inner(tags!inner(id,name,slug))'
      );
    }
    if (sort === 'most-commented') selection += ',comments(count)';

    let query = db.from('posts').select(selection, { count: 'exact' }).eq('status', 'published');

    const keyword = String(q).trim().replace(/[(),.%]/g, ' ');
    if (keyword) {
      const { data: matchingAuthors } = await db
        .from('users')
        .select('id')
        .eq('role', 'author')
        .or(`name.ilike.%${keyword}%,username.ilike.%${keyword}%`);
      const authorIds = (matchingAuthors || []).map((a) => a.id);
      const orParts = [
        `title.ilike.%${keyword}%`,
        `excerpt.ilike.%${keyword}%`,
        `content.ilike.%${keyword}%`,
      ];
      if (authorIds.length) {
        orParts.push(`author_id.in.(${authorIds.join(',')})`);
      }
      query = query.or(orParts.join(','));
    }

    if (category) query = query.eq('category_id', category);
    if (author) query = query.eq('author_id', author);
    if (tag) query = query.eq('post_tags.tags.slug', tag);

    if (sort === 'oldest') query = query.order('published_at', { ascending: true });
    else if (sort === 'most-viewed') query = query.order('views', { ascending: false });
    else query = query.order('published_at', { ascending: false });

    if (sort === 'most-commented') {
      query = query.range(0, 999);
      const { data, error, count } = await query;
      if (error) throw error;
      const sorted = (data || []).sort(
        (a, b) => (b.comments?.[0]?.count || 0) - (a.comments?.[0]?.count || 0)
      );
      const rows = sorted.slice((page - 1) * limit, page * limit);
      return res.json({
        items: rows,
        total: count || 0,
        page,
        pages: Math.ceil((count || 0) / limit),
      });
    }

    query = query.range((page - 1) * limit, page * limit - 1);
    const { data, error, count } = await query;
    if (error) throw error;
    res.json({
      items: data || [],
      total: count || 0,
      page,
      pages: Math.ceil((count || 0) / limit),
    });
  })
);

// Must come before /api/posts/:slug
app.get(
  '/api/posts/mine',
  auth,
  roles('author', 'administrator'),
  wrap(async (req, res) => {
    await publishDueScheduledPosts();
    let q = db
      .from('posts')
      .select(`${postSelect},media(id,file_url,file_name,file_type,caption,created_at)`)
      .order('updated_at', { ascending: false });
    if (req.user.role === 'author') q = q.eq('author_id', req.user.id);
    if (req.query.status) q = q.eq('status', req.query.status);
    const { data, error } = await q;
    if (error) throw error;
    res.json(data);
  })
);

app.get(
  '/api/posts/:slug',
  wrap(async (req, res) => {
    await publishDueScheduledPosts();
    const { data, error } = await db
      .from('posts')
      .select(
        `${postSelect},media(id,file_url,file_name,file_type,caption,created_at),comments(id,comment_text,status,created_at,users(name,username,profile_image))`
      )
      .eq('slug', req.params.slug)
      .eq('status', 'published')
      .eq('comments.status', 'approved')
      .maybeSingle();

    if (error) throw error;
    if (!data) return fail(res, 404, 'Blog post not found.');

    const token = req.headers.authorization?.replace(/^Bearer\s+/i, '').trim();
    let myComments = [];
    if (token) {
      const resolved = await resolveUserFromToken(token);
      if (resolved?.profile) {
        const { data: mine } = await db
          .from('comments')
          .select('id,comment_text,status,moderation_reason,created_at')
          .eq('post_id', data.id)
          .eq('user_id', resolved.profile.id)
          .order('created_at', { ascending: false });
        myComments = mine || [];
      }
    }

    const nextViews = (data.views || 0) + 1;
    await db.from('posts').update({ views: nextViews }).eq('id', data.id);
    await db.from('post_analytics').insert({ post_id: data.id, event_type: 'view' });

    res.json({ ...data, views: nextViews, my_comments: myComments });
  })
);

app.get(
  '/api/authors',
  wrap(async (_req, res) => {
    const { data, error } = await db
      .from('users')
      .select('id,name,username')
      .eq('role', 'author')
      .eq('account_status', 'active')
      .order('name');
    if (error) throw error;
    res.json(data);
  })
);

app.get(
  '/api/authors/:username',
  wrap(async (req, res) => {
    await publishDueScheduledPosts();
    const { data, error } = await db
      .from('users')
      .select(
        'id,name,username,bio,profile_image,contact_details,posts(id,title,slug,excerpt,content,featured_image,status,published_at,views,categories(name))'
      )
      .eq('username', req.params.username.toLowerCase())
      .eq('role', 'author')
      .eq('account_status', 'active')
      .maybeSingle();
    if (error) throw error;
    if (!data) return fail(res, 404, 'Author not found.');

    data.posts = (data.posts || [])
      .filter((p) => p.status === 'published' && p.published_at)
      .sort((a, b) => new Date(b.published_at) - new Date(a.published_at));
    res.json(data);
  })
);

// ==================== CURRENT USER PROFILE & NOTIFICATIONS ====================

app.get('/api/me', auth, (req, res) => res.json(req.user));

app.patch(
  '/api/me',
  auth,
  wrap(async (req, res) => {
    const { name, bio, contact_details, profile_image } = req.body;
    const updates = { updated_at: new Date().toISOString() };

    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
        return fail(res, 400, 'Name must contain 1–80 characters.');
      }
      updates.name = name.trim();
    }
    if (bio !== undefined) {
      if (bio !== null && (typeof bio !== 'string' || bio.length > 1000)) {
        return fail(res, 400, 'Bio must be 1,000 characters or fewer.');
      }
      updates.bio = bio;
    }
    if (contact_details !== undefined) {
      if (!contact_details || typeof contact_details !== 'object' || Array.isArray(contact_details)) {
        return fail(res, 400, 'Contact details must be valid fields.');
      }
      updates.contact_details = contact_details;
    }
    if (profile_image !== undefined) {
      if (
        profile_image !== null &&
        profile_image !== '' &&
        (!/^https:\/\//.test(profile_image) || profile_image.length > 2048)
      ) {
        return fail(res, 400, 'Profile image must be a secure image URL.');
      }
      updates.profile_image = profile_image || null;
    }

    const { data, error } = await db
      .from('users')
      .update(updates)
      .eq('id', req.user.id)
      .select()
      .single();
    if (error) throw error;

    await log(req.user.id, 'profile_updated', 'user', req.user.id);
    res.json(data);
  })
);

app.get(
  '/api/me/notifications',
  auth,
  wrap(async (req, res) => {
    const { data, error } = await db
      .from('notifications')
      .select('*')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw error;
    res.json(data);
  })
);

app.patch(
  '/api/me/notifications/read',
  auth,
  wrap(async (req, res) => {
    const { error } = await db
      .from('notifications')
      .update({ read_status: true })
      .eq('user_id', req.user.id);
    if (error) throw error;
    res.json({ ok: true });
  })
);

app.patch(
  '/api/me/notifications/:id/read',
  auth,
  wrap(async (req, res) => {
    const { data, error } = await db
      .from('notifications')
      .update({ read_status: true })
      .eq('id', req.params.id)
      .eq('user_id', req.user.id)
      .select()
      .maybeSingle();
    if (error) throw error;
    if (!data) return fail(res, 404, 'Notification not found.');
    res.json(data);
  })
);

// ==================== AUTHOR POSTS CRUD ====================

app.post(
  '/api/posts',
  auth,
  roles('author', 'administrator'),
  wrap(async (req, res) => {
    const {
      title,
      content,
      excerpt,
      category_id,
      featured_image,
      status = 'draft',
      scheduled_at,
      tags = [],
      media_ids = [],
    } = req.body;

    if (typeof title !== 'string' || !title.trim() || typeof content !== 'string' || !content.trim()) {
      return fail(res, 400, 'A title and content are required.');
    }
    if (title.trim().length > 200) {
      return fail(res, 400, 'Title must be 200 characters or fewer.');
    }
    if (!['draft', 'published', 'scheduled'].includes(status)) {
      return fail(res, 400, 'Choose a valid publication status.');
    }
    if (
      status === 'scheduled' &&
      (!scheduled_at ||
        Number.isNaN(new Date(scheduled_at).getTime()) ||
        new Date(scheduled_at) <= new Date())
    ) {
      return fail(res, 400, 'Choose a valid publication time in the future.');
    }
    if (!Array.isArray(tags)) return fail(res, 400, 'Tags must be a list.');
    if (!Array.isArray(media_ids)) return fail(res, 400, 'Media IDs must be a list.');

    const cleanCategoryId = category_id || null;
    if (cleanCategoryId) {
      const { data: category } = await db
        .from('categories')
        .select('id')
        .eq('id', cleanCategoryId)
        .maybeSingle();
      if (!category) return fail(res, 400, 'The selected category does not exist.');
    }

    const uniqueTags = [...new Set(tags.filter(Boolean))];
    if (uniqueTags.length) {
      const { data: found, error: tagError } = await db
        .from('tags')
        .select('id')
        .in('id', uniqueTags);
      if (tagError) throw tagError;
      if ((found || []).length !== uniqueTags.length) {
        return fail(res, 400, 'One or more selected tags do not exist.');
      }
    }

    const clean = sanitizePostHtml(content);
    if (!sanitizeHtml(clean, { allowedTags: [] }).trim() && !clean.includes('<img')) {
      return fail(res, 400, 'Post content is empty after removing unsafe markup.');
    }

    const slugBase = title
      .trim()
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 70);
    const slug = `${slugBase || 'post'}-${randomUUID().slice(0, 6)}`;

    const { data: post, error } = await db
      .from('posts')
      .insert({
        title: title.trim(),
        slug,
        content: clean,
        excerpt: typeof excerpt === 'string' && excerpt.trim() ? excerpt.trim().slice(0, 400) : null,
        author_id: req.user.id,
        category_id: cleanCategoryId,
        featured_image: featured_image || null,
        status,
        scheduled_at: status === 'scheduled' ? new Date(scheduled_at).toISOString() : null,
        published_at: status === 'published' ? new Date().toISOString() : null,
      })
      .select()
      .single();
    if (error) throw error;

    if (uniqueTags.length) {
      const { error: tagInsertError } = await db
        .from('post_tags')
        .insert(uniqueTags.map((tag_id) => ({ post_id: post.id, tag_id })));
      if (tagInsertError) {
        await db.from('posts').delete().eq('id', post.id);
        throw tagInsertError;
      }
    }

    const cleanMediaIds = [...new Set(media_ids.filter(Boolean))];
    if (cleanMediaIds.length) {
      await db
        .from('media')
        .update({ post_id: post.id })
        .in('id', cleanMediaIds)
        .eq('author_id', req.user.id);
    }

    await log(req.user.id, `post_${status}`, 'post', post.id);
    await notify(
      req.user.id,
      status === 'published' ? 'Post published' : status === 'scheduled' ? 'Post scheduled' : 'Draft saved',
      `“${title.trim()}” was saved as ${status}.`,
      'post'
    );
    res.status(201).json(post);
  })
);

app.patch(
  '/api/posts/:id',
  auth,
  roles('author', 'administrator'),
  wrap(async (req, res) => {
    const { data: old } = await db
      .from('posts')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (!old) return fail(res, 404, 'Post not found.');
    if (req.user.role === 'author' && old.author_id !== req.user.id) {
      return fail(res, 403, 'You can only edit your own posts.');
    }

    const { tags, media_ids, ...input } = req.body;
    const allowed = [
      'title',
      'content',
      'excerpt',
      'category_id',
      'featured_image',
      'status',
      'scheduled_at',
    ];
    const fields = {};
    for (const key of allowed) {
      if (input[key] !== undefined) fields[key] = input[key];
    }

    if (fields.title !== undefined) {
      if (typeof fields.title !== 'string' || !fields.title.trim() || fields.title.trim().length > 200) {
        return fail(res, 400, 'Title must contain 1–200 characters.');
      }
      fields.title = fields.title.trim();
    }
    if (fields.excerpt !== undefined) {
      fields.excerpt =
        typeof fields.excerpt === 'string' && fields.excerpt.trim()
          ? fields.excerpt.trim().slice(0, 400)
          : null;
    }
    if (fields.content !== undefined) {
      if (typeof fields.content !== 'string' || !fields.content.trim()) {
        return fail(res, 400, 'Post content is required.');
      }
      fields.content = sanitizePostHtml(fields.content);
      if (!sanitizeHtml(fields.content, { allowedTags: [] }).trim() && !fields.content.includes('<img')) {
        return fail(res, 400, 'Post content is empty after removing unsafe markup.');
      }
    }
    if (fields.status !== undefined && !['draft', 'published', 'scheduled', 'archived'].includes(fields.status)) {
      return fail(res, 400, 'Choose a valid publication status.');
    }
    if (fields.category_id !== undefined) {
      fields.category_id = fields.category_id || null;
      if (fields.category_id) {
        const { data: category } = await db
          .from('categories')
          .select('id')
          .eq('id', fields.category_id)
          .maybeSingle();
        if (!category) return fail(res, 400, 'The selected category does not exist.');
      }
    }
    if (fields.featured_image !== undefined) {
      fields.featured_image = fields.featured_image || null;
    }

    if (tags !== undefined && !Array.isArray(tags)) {
      return fail(res, 400, 'Tags must be a list.');
    }
    const uniqueTags = tags === undefined ? null : [...new Set(tags.filter(Boolean))];
    if (uniqueTags?.length) {
      const { data: found, error: tagError } = await db
        .from('tags')
        .select('id')
        .in('id', uniqueTags);
      if (tagError) throw tagError;
      if ((found || []).length !== uniqueTags.length) {
        return fail(res, 400, 'One or more selected tags do not exist.');
      }
    }

    if (fields.status === 'scheduled') {
      if (
        !fields.scheduled_at ||
        Number.isNaN(new Date(fields.scheduled_at).getTime()) ||
        new Date(fields.scheduled_at) <= new Date()
      ) {
        return fail(res, 400, 'Choose a valid publication time in the future.');
      }
      fields.scheduled_at = new Date(fields.scheduled_at).toISOString();
    } else if (fields.status) {
      fields.scheduled_at = null;
    }

    if (fields.status === 'published' && !old.published_at) {
      fields.published_at = new Date().toISOString();
    }

    const { data, error } = await db
      .from('posts')
      .update({ ...fields, updated_at: new Date().toISOString() })
      .eq('id', old.id)
      .select()
      .single();
    if (error) throw error;

    if (uniqueTags !== null) {
      const { error: removeError } = await db.from('post_tags').delete().eq('post_id', old.id);
      if (removeError) throw removeError;
      if (uniqueTags.length) {
        const { error: insertError } = await db
          .from('post_tags')
          .insert(uniqueTags.map((tag_id) => ({ post_id: old.id, tag_id })));
        if (insertError) throw insertError;
      }
    }

    if (Array.isArray(media_ids) && media_ids.length) {
      await db
        .from('media')
        .update({ post_id: old.id })
        .in('id', [...new Set(media_ids.filter(Boolean))])
        .eq('author_id', old.author_id);
    }

    await log(req.user.id, 'post_updated', 'post', old.id, { status: data.status });
    if (fields.status && fields.status !== old.status) {
      if (fields.status === 'published') {
        await notify(old.author_id, 'Post published', `“${data.title}” is now live.`, 'post');
      } else if (fields.status === 'scheduled') {
        await notify(
          old.author_id,
          'Post scheduled',
          `“${data.title}” is scheduled for ${new Date(data.scheduled_at).toLocaleString()}.`,
          'post'
        );
      }
    }

    res.json(data);
  })
);

app.delete(
  '/api/posts/:id',
  auth,
  roles('author', 'administrator'),
  wrap(async (req, res) => {
    const { data: post } = await db
      .from('posts')
      .select('id,author_id')
      .eq('id', req.params.id)
      .maybeSingle();
    if (!post) return fail(res, 404, 'Post not found.');
    if (req.user.role === 'author' && post.author_id !== req.user.id) {
      return fail(res, 403, 'You can only delete your own posts.');
    }
    const { error } = await db.from('posts').delete().eq('id', post.id);
    if (error) throw error;
    await log(req.user.id, 'post_deleted', 'post', post.id);
    res.json({ ok: true });
  })
);

// ==================== COMMENTS ====================

app.post(
  '/api/posts/:id/comments',
  auth,
  wrap(async (req, res) => {
    const text = String(req.body.comment_text || '').trim();
    if (!text) return fail(res, 400, 'Write a comment before submitting.');

    const { data: post } = await db
      .from('posts')
      .select('id,title,author_id,status')
      .eq('id', req.params.id)
      .maybeSingle();
    if (!post || post.status !== 'published') {
      return fail(res, 404, 'This post is not available for comments.');
    }

    const status = process.env.COMMENT_MODERATION === 'off' ? 'approved' : 'pending';
    const { data, error } = await db
      .from('comments')
      .insert({ post_id: post.id, user_id: req.user.id, comment_text: text, status })
      .select()
      .single();
    if (error) throw error;

    await notify(post.author_id, 'New comment', `${req.user.name} commented on “${post.title}”.`, 'comment');
    if (req.user.id !== post.author_id) {
      await notify(
        req.user.id,
        'Comment submitted',
        `Your comment on “${post.title}” is ${status}.`,
        'comment'
      );
    }
    await log(req.user.id, 'comment_submitted', 'comment', data.id);
    res.status(201).json(data);
  })
);

app.get(
  '/api/comments/mine',
  auth,
  wrap(async (req, res) => {
    if (req.user.role === 'reader') {
      const { data, error } = await db
        .from('comments')
        .select('*,posts(title,slug,author_id)')
        .eq('user_id', req.user.id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return res.json(data);
    }
    if (req.user.role === 'author') {
      const { data, error } = await db
        .from('comments')
        .select('*,posts!inner(title,slug,author_id)')
        .eq('posts.author_id', req.user.id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return res.json(data);
    }
    const { data, error } = await db
      .from('comments')
      .select('*,posts(title,slug,author_id)')
      .order('created_at', { ascending: false });
    if (error) throw error;
    res.json(data);
  })
);

app.get(
  '/api/admin/comments',
  auth,
  roles('author', 'administrator'),
  wrap(async (req, res) => {
    const selectStr =
      req.user.role === 'author'
        ? '*,posts!inner(title,author_id),users(name,username)'
        : '*,posts(title,author_id),users(name,username)';
    let q = db.from('comments').select(selectStr).order('created_at', { ascending: false });
    if (req.query.status && req.query.status !== 'all') q = q.eq('status', req.query.status);
    if (req.user.role === 'author') q = q.eq('posts.author_id', req.user.id);
    const { data, error } = await q;
    if (error) throw error;
    res.json(data);
  })
);

app.delete(
  '/api/admin/comments/:id',
  auth,
  roles('author', 'administrator'),
  wrap(async (req, res) => {
    const { data: comment } = await db
      .from('comments')
      .select('id,post_id,posts(author_id)')
      .eq('id', req.params.id)
      .maybeSingle();
    if (!comment) return fail(res, 404, 'Comment not found.');
    if (req.user.role === 'author' && comment.posts?.author_id !== req.user.id) {
      return fail(res, 403, 'You can only remove comments on your own posts.');
    }
    const { error } = await db.from('comments').delete().eq('id', comment.id);
    if (error) throw error;
    await log(req.user.id, 'comment_deleted', 'comment', comment.id);
    res.json({ ok: true });
  })
);

app.patch(
  '/api/admin/comments/:id',
  auth,
  roles('author', 'administrator'),
  wrap(async (req, res) => {
    const { status, moderation_reason } = req.body;
    if (!['pending', 'approved', 'hidden', 'rejected'].includes(status)) {
      return fail(res, 400, 'Invalid moderation status.');
    }
    const { data: comment } = await db
      .from('comments')
      .select('id,user_id,post_id,posts(author_id,title)')
      .eq('id', req.params.id)
      .maybeSingle();
    if (!comment) return fail(res, 404, 'Comment not found.');
    if (req.user.role === 'author' && comment.posts?.author_id !== req.user.id) {
      return fail(res, 403, 'You can only moderate comments on your own posts.');
    }
    const { data, error } = await db
      .from('comments')
      .update({
        status,
        moderation_reason: moderation_reason || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', comment.id)
      .select()
      .single();
    if (error) throw error;
    await notify(
      data.user_id,
      'Comment updated',
      `Your comment on “${comment.posts?.title || 'a post'}” is now ${status}.`,
      'moderation'
    );
    await log(req.user.id, `comment_${status}`, 'comment', data.id);
    res.json(data);
  })
);

// ==================== MEDIA UPLOAD & LIBRARY ====================

app.post(
  '/api/upload',
  auth,
  wrap(async (req, res) => {
    const { fileName, contentType, base64, caption = '', post_id = null } = req.body;
    if (!base64 || !/^image\/(jpeg|png|webp|gif)$/.test(contentType || '')) {
      return fail(res, 400, 'Upload a JPEG, PNG, WebP, or GIF image.');
    }
    const buffer = Buffer.from(base64, 'base64');
    if (!buffer.length) return fail(res, 400, 'The selected image is empty or invalid.');
    if (buffer.length > 5 * 1024 * 1024) {
      return fail(res, 413, 'Images must be smaller than 5 MB.');
    }

    if (post_id) {
      if (!['author', 'administrator'].includes(req.user.role)) {
        return fail(res, 403, 'Only authors can attach media to posts.');
      }
      const { data: post } = await db
        .from('posts')
        .select('id,author_id')
        .eq('id', post_id)
        .maybeSingle();
      if (!post) return fail(res, 404, 'Post not found.');
      if (req.user.role === 'author' && post.author_id !== req.user.id) {
        return fail(res, 403, 'You can only attach media to your own posts.');
      }
    }

    const safeName = (fileName || 'image').replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${req.user.id}/${Date.now()}-${randomUUID()}-${safeName}`;
    const bucket = process.env.MEDIA_BUCKET || 'blog-media';
    const { error } = await db.storage
      .from(bucket)
      .upload(path, buffer, { contentType, upsert: false });
    if (error) {
      return fail(res, 400, 'The image could not be uploaded. Check that the blog-media bucket exists.');
    }

    const { data: pub } = db.storage.from(bucket).getPublicUrl(path);
    const { data, error: me } = await db
      .from('media')
      .insert({
        author_id: req.user.id,
        post_id: post_id || null,
        file_url: pub.publicUrl,
        file_name: fileName || safeName,
        file_type: contentType,
        file_size: buffer.length,
        caption: String(caption).slice(0, 300),
      })
      .select()
      .single();
    if (me) throw me;
    await log(req.user.id, 'media_uploaded', 'media', data.id, { file_name: data.file_name });
    res.status(201).json(data);
  })
);

app.get(
  '/api/media',
  auth,
  roles('author', 'administrator'),
  wrap(async (req, res) => {
    let q = db.from('media').select('*').order('created_at', { ascending: false });
    if (req.user.role === 'author') q = q.eq('author_id', req.user.id);
    if (req.query.post_id) q = q.eq('post_id', req.query.post_id);
    const { data, error } = await q;
    if (error) throw error;
    res.json(data);
  })
);

app.delete(
  '/api/media/:id',
  auth,
  roles('author', 'administrator'),
  wrap(async (req, res) => {
    const { data: item } = await db
      .from('media')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (!item) return fail(res, 404, 'Media file not found.');
    if (req.user.role === 'author' && item.author_id !== req.user.id) {
      return fail(res, 403, 'You can only delete your own media.');
    }

    const bucket = process.env.MEDIA_BUCKET || 'blog-media';
    const marker = `/storage/v1/object/public/${bucket}/`;
    const idx = item.file_url?.indexOf(marker) ?? -1;
    if (idx !== -1) {
      const storagePath = decodeURIComponent(item.file_url.slice(idx + marker.length));
      await db.storage.from(bucket).remove([storagePath]).catch(() => {});
    }

    await db.from('posts').update({ featured_image: null }).eq('featured_image', item.file_url);
    const { error } = await db.from('media').delete().eq('id', item.id);
    if (error) throw error;
    await log(req.user.id, 'media_deleted', 'media', item.id);
    res.json({ ok: true });
  })
);

// ==================== ADMIN & TAXONOMY ====================

app.get(
  '/api/admin/users',
  auth,
  roles('administrator'),
  wrap(async (req, res) => {
    let q = db.from('users').select('*', { count: 'exact' }).order('created_at', { ascending: false });
    if (req.query.role) q = q.eq('role', req.query.role);
    if (req.query.q) {
      q = q.or(`name.ilike.%${req.query.q}%,username.ilike.%${req.query.q}%,email.ilike.%${req.query.q}%`);
    }
    const { data, error, count } = await q;
    if (error) throw error;
    res.json({ items: data, total: count });
  })
);

app.patch(
  '/api/admin/users/:id',
  auth,
  roles('administrator'),
  wrap(async (req, res) => {
    if (req.params.id === req.user.id && req.body.role && req.body.role !== 'administrator') {
      return fail(res, 400, 'You cannot remove your own administrator access.');
    }
    const allowed = {};
    for (const k of ['role', 'account_status']) {
      if (req.body[k] !== undefined) allowed[k] = req.body[k];
    }
    if (allowed.role && !['reader', 'author', 'administrator'].includes(allowed.role)) {
      return fail(res, 400, 'Invalid role.');
    }
    if (allowed.account_status && !['active', 'inactive'].includes(allowed.account_status)) {
      return fail(res, 400, 'Invalid account status.');
    }
    const { data, error } = await db
      .from('users')
      .update(allowed)
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;
    await log(req.user.id, 'user_updated', 'user', data.id, allowed);
    res.json(data);
  })
);

app.delete(
  '/api/admin/users/:id',
  auth,
  roles('administrator'),
  wrap(async (req, res) => {
    if (req.params.id === req.user.id) {
      return fail(res, 400, 'You cannot delete your own administrator account.');
    }
    const { error } = await db.auth.admin.deleteUser(req.params.id);
    if (error) throw error;
    await log(req.user.id, 'user_deleted', 'user', req.params.id);
    res.json({ ok: true });
  })
);

app.post(
  '/api/admin/categories',
  auth,
  roles('author', 'administrator'),
  wrap(async (req, res) => {
    const { name, description = '' } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Category name is required.');
    const slug = name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const { data, error } = await db
      .from('categories')
      .insert({ name: name.trim(), slug, description })
      .select()
      .single();
    if (error?.code === '23505') return fail(res, 409, 'That category already exists.');
    if (error) throw error;
    res.status(201).json(data);
  })
);

app.delete(
  '/api/admin/categories/:id',
  auth,
  roles('administrator'),
  wrap(async (req, res) => {
    const { error } = await db.from('categories').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  })
);

app.patch(
  '/api/admin/categories/:id',
  auth,
  roles('administrator'),
  wrap(async (req, res) => {
    const { name, description } = req.body;
    const updates = {};
    if (name !== undefined) {
      if (!name.trim()) return fail(res, 400, 'Category name is required.');
      updates.name = name.trim();
      updates.slug = name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
    }
    if (description !== undefined) updates.description = description;
    const { data, error } = await db
      .from('categories')
      .update(updates)
      .eq('id', req.params.id)
      .select()
      .single();
    if (error?.code === '23505') return fail(res, 409, 'That category already exists.');
    if (error) throw error;
    res.json(data);
  })
);

app.post(
  '/api/admin/tags',
  auth,
  roles('author', 'administrator'),
  wrap(async (req, res) => {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Tag name is required.');
    const slug = name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const { data, error } = await db
      .from('tags')
      .insert({ name: name.trim(), slug })
      .select()
      .single();
    if (error?.code === '23505') return fail(res, 409, 'That tag already exists.');
    if (error) throw error;
    res.status(201).json(data);
  })
);

app.patch(
  '/api/admin/tags/:id',
  auth,
  roles('administrator'),
  wrap(async (req, res) => {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Tag name is required.');
    const slug = name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const { data, error } = await db
      .from('tags')
      .update({ name: name.trim(), slug })
      .eq('id', req.params.id)
      .select()
      .single();
    if (error?.code === '23505') return fail(res, 409, 'That tag already exists.');
    if (error) throw error;
    res.json(data);
  })
);

app.delete(
  '/api/admin/tags/:id',
  auth,
  roles('administrator'),
  wrap(async (req, res) => {
    const { error } = await db.from('tags').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  })
);

app.get(
  '/api/admin/analytics',
  auth,
  roles('administrator'),
  wrap(async (_req, res) => {
    const tables = ['users', 'posts', 'comments', 'categories'];
    const stats = {};
    for (const t of tables) {
      const { count, error } = await db.from(t).select('*', { count: 'exact', head: true });
      if (error) throw error;
      stats[t] = count || 0;
    }
    for (const status of ['published', 'draft', 'scheduled']) {
      const { count } = await db
        .from('posts')
        .select('*', { count: 'exact', head: true })
        .eq('status', status);
      stats[status] = count || 0;
    }
    const { count: pending } = await db
      .from('comments')
      .select('*', { count: 'exact', head: true })
      .eq('status', 'pending');
    stats.pending_comments = pending || 0;
    res.json(stats);
  })
);

app.get(
  '/api/admin/reports',
  auth,
  roles('administrator'),
  wrap(async (_req, res) => {
    const { data, error } = await db
      .from('reports')
      .select('*')
      .order('generated_at', { ascending: false })
      .limit(100);
    if (error) throw error;
    res.json(data);
  })
);

app.post(
  '/api/admin/reports',
  auth,
  roles('administrator'),
  wrap(async (req, res) => {
    const { report_type, start_date, end_date } = req.body;
    const allowed = ['users', 'posts', 'comments', 'engagement', 'categories', 'activity'];
    if (!allowed.includes(report_type)) return fail(res, 400, 'Choose a valid report type.');
    if (start_date && (!/^\d{4}-\d{2}-\d{2}$/.test(start_date) || Number.isNaN(Date.parse(start_date)))) {
      return fail(res, 400, 'Start date must be a valid date.');
    }
    if (end_date && (!/^\d{4}-\d{2}-\d{2}$/.test(end_date) || Number.isNaN(Date.parse(end_date)))) {
      return fail(res, 400, 'End date must be a valid date.');
    }
    if (start_date && end_date && start_date > end_date) {
      return fail(res, 400, 'Start date must be on or before end date.');
    }

    const table = {
      users: 'users',
      posts: 'posts',
      comments: 'comments',
      engagement: 'post_analytics',
      categories: 'categories',
      activity: 'activity_logs',
    }[report_type];
    const dateField = report_type === 'engagement' ? 'viewed_at' : 'created_at';

    let q = db.from(table).select('*').order(dateField, { ascending: false }).limit(1000);
    if (start_date) q = q.gte(dateField, `${start_date}T00:00:00.000Z`);
    if (end_date) q = q.lte(dateField, `${end_date}T23:59:59.999Z`);
    const { data, error } = await q;
    if (error) throw error;

    const { data: report, error: re } = await db
      .from('reports')
      .insert({
        report_type,
        start_date: start_date || null,
        end_date: end_date || null,
        details: { rows: data || [], total: (data || []).length },
        generated_by: req.user.id,
      })
      .select()
      .single();
    if (re) throw re;
    res.status(201).json(report);
  })
);

app.get(
  '/api/admin/posts',
  auth,
  roles('administrator'),
  wrap(async (_req, res) => {
    await publishDueScheduledPosts();
    const { data, error } = await db
      .from('posts')
      .select(postSelect)
      .order('updated_at', { ascending: false });
    if (error) throw error;
    res.json(data);
  })
);

// ==================== AUTHOR ANALYTICS & ACTIVITY ====================

app.get(
  '/api/author/analytics',
  auth,
  roles('author', 'administrator'),
  wrap(async (req, res) => {
    await publishDueScheduledPosts();
    let q = db
      .from('posts')
      .select('id,title,slug,status,views,published_at,scheduled_at,updated_at,categories(name)')
      .order('updated_at', { ascending: false });
    if (req.user.role === 'author') q = q.eq('author_id', req.user.id);
    const { data: postsData, error } = await q;
    if (error) throw error;

    const posts = postsData || [];
    const postIds = posts.map((p) => p.id);

    let comments = [];
    if (postIds.length) {
      const { data: commentsData, error: ce } = await db
        .from('comments')
        .select('id,post_id,status')
        .in('post_id', postIds);
      if (ce) throw ce;
      comments = commentsData || [];
    }

    const commentCountByPost = {};
    const approvedCountByPost = {};
    for (const c of comments) {
      commentCountByPost[c.post_id] = (commentCountByPost[c.post_id] || 0) + 1;
      if (c.status === 'approved') {
        approvedCountByPost[c.post_id] = (approvedCountByPost[c.post_id] || 0) + 1;
      }
    }

    const enrichedPosts = posts.map((p) => ({
      ...p,
      comments_count: commentCountByPost[p.id] || 0,
      approved_comments_count: approvedCountByPost[p.id] || 0,
    }));

    const mostViewed = [...enrichedPosts]
      .sort((a, b) => (b.views || 0) - (a.views || 0))
      .slice(0, 5);

    const engagement = enrichedPosts.slice(0, 8).map((p) => ({
      name: p.title.length > 22 ? `${p.title.slice(0, 22)}…` : p.title,
      views: p.views || 0,
      comments: p.comments_count,
    }));

    res.json({
      total_posts: enrichedPosts.length,
      published: enrichedPosts.filter((p) => p.status === 'published').length,
      drafts: enrichedPosts.filter((p) => p.status === 'draft').length,
      scheduled: enrichedPosts.filter((p) => p.status === 'scheduled').length,
      total_views: enrichedPosts.reduce((sum, p) => sum + (p.views || 0), 0),
      total_comments: comments.length,
      approved_comments: comments.filter((c) => c.status === 'approved').length,
      pending_comments: comments.filter((c) => c.status === 'pending').length,
      most_viewed: mostViewed,
      engagement,
      posts: enrichedPosts,
    });
  })
);

app.get(
  '/api/activity',
  auth,
  roles('author', 'administrator'),
  wrap(async (req, res) => {
    let q = db.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(50);
    if (req.user.role === 'author') q = q.eq('user_id', req.user.id);
    const { data, error } = await q;
    if (error) throw error;
    res.json(data);
  })
);

// Backend scheduler: scheduled posts publish automatically even when the browser is closed.
if (!process.env.VERCEL) {
  setInterval(() => {
    publishDueScheduledPosts();
  }, 15_000);
}

// Serve built frontend in single-service non-Vercel deployments when frontend/dist exists.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../../frontend/dist');
const distIndex = path.join(distDir, 'index.html');
if (!process.env.VERCEL && fs.existsSync(distIndex)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => res.sendFile(distIndex));
}

if (!process.env.VERCEL) {
  app.listen(port, () => console.log(`Blog CMS API listening on http://localhost:${port}`));
}

export default app;
