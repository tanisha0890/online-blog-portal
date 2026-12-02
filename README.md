# Ink & Ideas — Online Blog Content Management System

Responsive React/Vite blog with an Express API and Supabase Auth, PostgreSQL, and Storage. Public readers can discover and read published posts. Readers, authors, and administrators have role-specific workspaces.

Login, registration, and logout are handled in the browser by the small JavaScript module `frontend/src/auth.js`; it sends ordinary `fetch` requests to the Express API. Password storage and verification remain with Supabase Auth, and the API checks each account's role before allowing protected actions.

## Run locally

1. In Supabase SQL Editor, run `database/schema.sql`. Optionally run `database/seed.sql` for starter categories and tags.
2. Configure `backend/.env` with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. The service key is server-only.
3. Configure `frontend/.env` with `VITE_API_URL=http://localhost:4000/api`.
4. At the project root, run `npm install` and `npm run dev`. Vite serves the site at `http://localhost:5173`; check the API at `http://localhost:4000/api/health`.

Public registration creates Reader or Author accounts. To create the first administrator, create an Auth user in Supabase Dashboard, then insert its matching profile:

```sql
insert into public.users(id,name,username,email,role,account_status)
values ('AUTH_USER_UUID','Site Administrator','site-admin','admin@example.com','administrator','active');
```

## Functional requirement coverage

| Report requirement | Implementation in this workspace | Verification status |
| --- | --- | --- |
| 1.1 Registration | Reader/Author form, duplicate checks, Supabase Auth account and profile creation | Implemented; fresh live registration needs recheck against the configured project |
| 1.2 Login | Email or username/password login, role dashboard, inactive-account and invalid-credential errors | Implemented; live API connection is currently unavailable |
| 1.3 Profile management | Name, bio, profile image, and contact fields; persisted via API | Implemented; save/reload not verified |
| 1.4 Post creation | Author draft editor with title, content, category, tags, and media association | Implemented; end-to-end persistence not verified |
| 1.5 Post editing | Author-owned post updates and administrator editing | Implemented; permission paths not fully exercised |
| 1.6 Media upload | Validated image uploads, captions, post association, and media library | Implemented; live Storage upload not verified |
| 1.7 Categories and tags | Author/admin category and tag management, with validation | Implemented; CRUD not fully exercised |
| 1.8 Comments | Reader comments, author/admin moderation, and reader status view | Implemented; end-to-end moderation not verified |
| 1.9 Search and view | Published-post keyword, category, tag, author filters, paging, detail view | Implemented; live queries not fully exercised |
| 1.10 Publishing/scheduling | Draft, publish, and future schedule handling by API worker | Implemented; scheduled transition not verified live |
| 1.11 Notifications/reports | Event notifications, author activity analytics, saved admin reports with date filters | Implemented; live delivery and report contents not fully verified |

These statuses describe source implementation, not a claim that all flows passed functional testing. In the supplied PDF, the DFD and Data Dictionary use inconsistent labels/numbering for category/tag, comments, and media stores. The implementation uses the entity names and explicit Functional Requirements as the basis for its tables. The Level 0 diagram also mentions a reader subscription request that has no corresponding Functional Requirement or data dictionary entry, so no subscription feature was added.

## Main routes

- Public: `/`, `/blogs`, `/blogs/:slug`, `/authors/:username`, `/about`, `/login`, `/register`.
- Reader: `/reader/dashboard`, `/reader/comments`, `/reader/notifications`, `/reader/profile`.
- Author: `/author/dashboard`, `/author/posts`, `/author/posts/create`, `/author/comments`, `/author/analytics`, `/author/media`, `/author/categories`, `/author/tags`, `/author/notifications`, `/author/profile`.
- Administrator: `/admin/dashboard`, `/admin/users`, `/admin/posts`, `/admin/comments`, `/admin/categories`, `/admin/analytics`, `/admin/notifications`.

The API enforces roles independently of frontend routes. Passwords are handled by Supabase Auth; profiles live in `public.users`. RLS is enabled by the supplied schema. The Express API uses a service role, so its authentication and authorization checks must remain enabled. New comments default to pending when `COMMENT_MODERATION=approval`; scheduled publishing runs every 30 seconds in the API process.

## Troubleshooting

- `Supabase is not configured`: check `backend/.env` and restart the API.
- `Failed to fetch`: check that both dev servers are running and that `VITE_API_URL` points to the API; open `/api/health` directly.
- Login or profile says the account is unavailable: confirm the Auth user has a matching `public.users` row with `account_status='active'` in the same Supabase project configured for the API.
- Image upload fails: run `database/schema.sql` and confirm the `blog-media` bucket exists.
- No posts appear: public discovery only shows published posts.
