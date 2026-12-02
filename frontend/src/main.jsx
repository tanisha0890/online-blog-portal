import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  useNavigate,
  useParams,
  useSearchParams,
  useLocation,
  Navigate,
} from 'react-router-dom';
import DOMPurify from 'dompurify';
import {
  Search,
  ArrowRight,
  Clock3,
  Eye,
  Menu,
  Plus,
  LayoutDashboard,
  FileText,
  BarChart3,
  Users,
  Tags,
  MessageSquare,
  Image as ImageIcon,
  Bell,
  LogOut,
  ChevronRight,
  Trash2,
  Edit3,
  Check,
  BookOpen,
  UserRound,
  CalendarDays,
  X,
  Copy,
} from 'lucide-react';
import {
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
} from 'recharts';
import './style.css';
import TagAdmin from './TagAdmin.jsx';
import { registerAccount, signIn, refreshAuthSession, signOut } from './auth.js';

const API =
  import.meta.env.VITE_API_URL || (import.meta.env.PROD ? '/api' : 'http://localhost:4000/api');
const C = createContext(null);

const roleHome = (role) =>
  role === 'administrator'
    ? '/admin/dashboard'
    : role === 'author'
    ? '/author/dashboard'
    : '/reader/dashboard';

const toLocalInputValue = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
};

function Provider({ children }) {
  const [user, setUser] = useState(() => {
    if (!localStorage.getItem('cms-token')) {
      localStorage.removeItem('cms-user');
      localStorage.removeItem('cms-refresh-token');
      return null;
    }
    try {
      return JSON.parse(localStorage.getItem('cms-user') || 'null');
    } catch {
      return null;
    }
  });
  const [authReady, setAuthReady] = useState(() => !localStorage.getItem('cms-token'));
  const [toast, setToast] = useState('');

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3600);
    return () => clearTimeout(t);
  }, [toast]);

  const clearSession = () => {
    localStorage.removeItem('cms-token');
    localStorage.removeItem('cms-refresh-token');
    localStorage.removeItem('cms-user');
    setUser(null);
  };

  const call = async (path, opts = {}, retry = true) => {
    const token = localStorage.getItem('cms-token');
    let r;
    try {
      r = await fetch(API + path, {
        ...opts,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...opts.headers,
        },
      });
    } catch {
      throw new Error('Cannot reach the server. Please ensure the API is running.');
    }
    if (r.status === 401 && retry && localStorage.getItem('cms-refresh-token')) {
      try {
        const refreshed = await refreshAuthSession();
        if (refreshed) {
          setUser(refreshed);
          return call(path, opts, false);
        }
      } catch {
        // Refresh failed; fall through to error handling.
      }
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  };

  const signin = async (identity, password) => {
    const account = await signIn(identity, password);
    setUser(account);
    setAuthReady(true);
    return account;
  };

  useEffect(() => {
    const token = localStorage.getItem('cms-token');
    if (!token) {
      clearSession();
      setAuthReady(true);
      return;
    }
    call('/me')
      .then((profile) => {
        setUser(profile);
        localStorage.setItem('cms-user', JSON.stringify(profile));
      })
      .catch(() => {
        clearSession();
      })
      .finally(() => {
        setAuthReady(true);
      });
  }, []);

  const signout = async () => {
    await signOut(localStorage.getItem('cms-token'));
    setUser(null);
  };

  return (
    <C.Provider value={{ user, setUser, authReady, call, signin, signout, toast, setToast }}>
      {children}
      {toast && <div className="toast">{toast}</div>}
    </C.Provider>
  );
}

const useApp = () => useContext(C);

function Protected({ roles, children }) {
  const { user, authReady, setToast } = useApp();
  const nav = useNavigate();

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      nav('/login', { replace: true });
    } else if (roles && !roles.includes(user.role)) {
      setToast('You do not have permission to access that page.');
      nav(roleHome(user.role), { replace: true });
    }
  }, [user, authReady, roles, nav]);

  if (!authReady) return <div className="loading">Checking session…</div>;
  if (!user || (roles && !roles.includes(user.role))) return null;
  return children;
}

function Header() {
  const { user, signout } = useApp();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();

  const handleSignOut = async () => {
    setOpen(false);
    await signout();
    nav('/login');
  };

  return (
    <header className="top">
      <Link className="brand" to="/" onClick={() => setOpen(false)}>
        <span className="brand-mark">i</span> ink<span className="amp">&</span>ideas
      </Link>
      <button className="mobile-menu" onClick={() => setOpen(!open)} aria-label="Toggle menu">
        <Menu />
      </button>
      <nav className={open ? 'nav open' : 'nav'}>
        <Link to="/blogs" onClick={() => setOpen(false)}>
          Explore
        </Link>
        <a href="/#categories" onClick={() => setOpen(false)}>
          Categories
        </a>
        <Link to="/about" onClick={() => setOpen(false)}>
          About
        </Link>
        {user ? (
          <>
            <Link className="nav-dash" to={roleHome(user.role)} onClick={() => setOpen(false)}>
              Dashboard
            </Link>
            <button className="text-btn" onClick={handleSignOut}>
              Log out
            </button>
          </>
        ) : (
          <>
            <Link to="/login" onClick={() => setOpen(false)}>
              Log in
            </Link>
            <Link className="btn btn-dark small" to="/register" onClick={() => setOpen(false)}>
              Create account <ArrowRight size={15} />
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}

function Shell({ children }) {
  return (
    <>
      <Header />
      {children}
      <footer>
        <div className="footer-inner">
          <Link className="brand" to="/">
            <span className="brand-mark">i</span> ink<span className="amp">&</span>ideas
          </Link>
          <p>Stories worth slowing down for.</p>
          <small>© {new Date().getFullYear()} Ink & Ideas</small>
        </div>
      </footer>
    </>
  );
}

const excerpt = (s = '') => {
  const plain = s.replace(/<[^>]*>/g, '');
  return plain.slice(0, 155) + (plain.length > 155 ? '…' : '');
};

function Card({ p }) {
  const plainWords = (p.content || '').replace(/<[^>]*>/g, '').trim().split(/\s+/).filter(Boolean).length;
  return (
    <article className="post-card">
      <Link to={`/blogs/${p.slug}`} className="card-image">
        {p.featured_image ? (
          <img src={p.featured_image} alt={p.title} />
        ) : (
          <div className="image-placeholder">
            <BookOpen size={26} />
          </div>
        )}
        <span>{p.categories?.name || 'Journal'}</span>
      </Link>
      <div className="card-body">
        <div className="card-meta">
          {p.users?.name || 'Ink & Ideas'} <i>·</i>{' '}
          {p.published_at ? new Date(p.published_at).toLocaleDateString('en', { month: 'short', day: 'numeric' }) : ''}
        </div>
        <Link to={`/blogs/${p.slug}`}>
          <h3>{p.title}</h3>
        </Link>
        <p>{p.excerpt || excerpt(p.content)}</p>
        <div className="card-foot">
          <span>
            <Clock3 size={14} /> {Math.max(1, Math.ceil(plainWords / 220))} min read
          </span>
          <span>
            <Eye size={14} /> {p.views || 0}
          </span>
        </div>
      </div>
    </article>
  );
}

function Home() {
  const { call } = useApp();
  const nav = useNavigate();
  const [posts, setPosts] = useState([]);
  const [cats, setCats] = useState([]);
  const [q, setQ] = useState('');

  useEffect(() => {
    call('/posts?sort=latest&limit=6')
      .then((x) => setPosts(x.items || []))
      .catch(() => {});
    call('/categories')
      .then(setCats)
      .catch(() => {});
  }, []);

  return (
    <Shell>
      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">
              <span className="dot" /> A home for thoughtful writing
            </p>
            <h1>
              Ideas are better
              <br />
              when <em>shared.</em>
            </h1>
            <p className="hero-sub">
              A quiet corner of the internet for curious minds, honest stories, and perspectives worth passing on.
            </p>
            <form
              className="hero-search"
              onSubmit={(e) => {
                e.preventDefault();
                nav(`/blogs?q=${encodeURIComponent(q.trim())}`);
              }}
            >
              <Search size={19} />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search stories, topics, authors…"
              />
              <button className="btn btn-dark">
                Explore <ArrowRight size={16} />
              </button>
            </form>
            <div className="hero-note">
              <div className="avatar-stack">
                <i>J</i>
                <i>M</i>
                <i>A</i>
              </div>
              <span>
                Made for readers and writers
                <br />
                <b>One good story at a time</b>
              </span>
            </div>
          </div>
          <div className="hero-art">
            <div className="art-blob"></div>
            <div className="art-card art-one">
              <span>FIELD NOTES · 04</span>
              <strong>
                The art of
                <br />
                noticing
              </strong>
              <i>Stories begin before the first word.</i>
              <div className="scribble">✳</div>
            </div>
            <div className="art-card art-two">
              <div className="art-circle">
                read
                <br />
                slowly
              </div>
              <small>
                ISSUE NO. 08
                <br />
                SPRING EDITION
              </small>
            </div>
            <div className="art-stamp">
              EST. 2024
              <br />✳
            </div>
          </div>
        </section>

        <section className="section">
          <div className="section-head">
            <div>
              <p className="eyebrow">A little inspiration</p>
              <h2>Stories to sit with</h2>
            </div>
            <Link className="link-arrow" to="/blogs">
              All stories <ArrowRight size={16} />
            </Link>
          </div>
          {posts.length ? (
            <div className="post-grid">
              {posts.slice(0, 6).map((p) => (
                <Card key={p.id} p={p} />
              ))}
            </div>
          ) : (
            <Empty
              title="Your next favorite story is waiting"
              message="When writers publish, their latest stories will find a home here."
            />
          )}
        </section>

        <section className="category-band" id="categories">
          <div>
            <p className="eyebrow">Follow your curiosity</p>
            <h2>Explore by mood</h2>
          </div>
          <div className="category-chips">
            {cats.length ? (
              cats.map((c) => (
                <Link key={c.id} to={`/blogs?category=${c.id}`} className="chip">
                  {c.name}
                  <ArrowRight size={14} />
                </Link>
              ))
            ) : (
              <Link to="/blogs" className="chip">
                Browse all stories
                <ArrowRight size={14} />
              </Link>
            )}
          </div>
        </section>

        <section className="quote-section">
          <span>✳</span>
          <blockquote>
            “The world is full of magic things, patiently waiting for our senses to grow sharper.”
          </blockquote>
          <small>— W. B. Yeats</small>
        </section>

        <section className="writer-cta">
          <div>
            <p className="eyebrow">Have a story to tell?</p>
            <h2>
              Your words belong
              <br />
              in the world.
            </h2>
            <p>Start writing, share your perspective, and find the readers who need it.</p>
          </div>
          <Link className="btn btn-dark" to="/register?role=author">
            Start writing <ArrowRight size={16} />
          </Link>
        </section>
      </main>
    </Shell>
  );
}

function Explore() {
  const { call } = useApp();
  const [result, setResult] = useState({ items: [], total: 0, pages: 0, page: 1 });
  const [cats, setCats] = useState([]);
  const [tags, setTags] = useState([]);
  const [authors, setAuthors] = useState([]);
  const [params, sp] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const [sort, setSort] = useState(params.get('sort') || 'latest');
  const [loading, setLoading] = useState(true);

  const category = params.get('category') || '';
  const tag = params.get('tag') || '';
  const author = params.get('author') || '';
  const page = Math.max(1, Number(params.get('page')) || 1);

  useEffect(() => {
    setQ(params.get('q') || '');
  }, [params]);

  useEffect(() => {
    call('/categories').then(setCats).catch(() => {});
    call('/tags').then(setTags).catch(() => {});
    call('/authors').then(setAuthors).catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    const query = new URLSearchParams({
      q,
      category,
      tag,
      author,
      sort,
      page: String(page),
      limit: '12',
    });
    call(`/posts?${query}`)
      .then((x) => setResult(x))
      .catch(() => setResult({ items: [], total: 0, pages: 0, page: 1 }))
      .finally(() => setLoading(false));
  }, [q, category, tag, author, sort, page]);

  const update = (key, value) => {
    const next = {};
    if (category) next.category = category;
    if (tag) next.tag = tag;
    if (author) next.author = author;
    if (q) next.q = q;
    if (value) next[key] = value;
    else delete next[key];
    next.page = '1';
    sp(next);
  };

  return (
    <Shell>
      <main className="page-wrap">
        <div className="page-title">
          <p className="eyebrow">THE JOURNAL</p>
          <h1>Explore stories</h1>
          <p>Fresh perspectives, thoughtful essays, and ideas to take with you.</p>
        </div>
        <div className="filter-row">
          <label className="search-field">
            <Search size={18} />
            <input
              placeholder="Search titles, keywords, or authors"
              value={q}
              onChange={(e) => {
                const val = e.target.value;
                setQ(val);
                const next = Object.fromEntries(params);
                if (val) next.q = val;
                else delete next.q;
                next.page = '1';
                sp(next);
              }}
            />
          </label>
          <select value={category} onChange={(e) => update('category', e.target.value)}>
            <option value="">All categories</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select value={tag} onChange={(e) => update('tag', e.target.value)}>
            <option value="">All tags</option>
            {tags.map((t) => (
              <option key={t.id} value={t.slug}>
                {t.name}
              </option>
            ))}
          </select>
          <select value={author} onChange={(e) => update('author', e.target.value)}>
            <option value="">All authors</option>
            {authors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              if (page !== 1) sp({ ...Object.fromEntries(params), page: '1' });
            }}
          >
            <option value="latest">Latest</option>
            <option value="oldest">Oldest</option>
            <option value="most-viewed">Most viewed</option>
            <option value="most-commented">Most discussed</option>
          </select>
        </div>

        {loading ? (
          <div className="loading">Finding good stories…</div>
        ) : result.items?.length ? (
          <>
            <div className="post-grid three">
              {result.items.map((p) => (
                <Card key={p.id} p={p} />
              ))}
            </div>
            {result.pages > 1 && (
              <div className="pagination">
                <button
                  className="btn btn-light"
                  disabled={page <= 1}
                  onClick={() =>
                    sp({ ...Object.fromEntries(params), ...(q ? { q } : {}), page: String(page - 1) })
                  }
                >
                  Previous
                </button>
                <span>
                  Page {page} of {result.pages} · {result.total} stories
                </span>
                <button
                  className="btn btn-light"
                  disabled={page >= result.pages}
                  onClick={() =>
                    sp({ ...Object.fromEntries(params), ...(q ? { q } : {}), page: String(page + 1) })
                  }
                >
                  Next
                </button>
              </div>
            )}
          </>
        ) : (
          <Empty title="No stories found" message="Try another phrase or clear your filters." />
        )}
      </main>
    </Shell>
  );
}

function Article() {
  const { slug } = useParams();
  const { call, user, setToast } = useApp();
  const [p, setPost] = useState(null);
  const [loading, setLoading] = useState(true);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = () => {
    setLoading(true);
    call(`/posts/${slug}`)
      .then(setPost)
      .catch(() => setPost(null))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [slug]);

  if (loading) {
    return (
      <Shell>
        <div className="loading">Opening story…</div>
      </Shell>
    );
  }

  if (!p) {
    return (
      <Shell>
        <div className="empty page-wrap">
          <h2>This story isn't available</h2>
          <p>It may still be a draft, scheduled for later, or removed.</p>
          <Link to="/blogs">Browse all stories</Link>
        </div>
      </Shell>
    );
  }

  const send = async (e) => {
    e.preventDefault();
    if (!comment.trim()) {
      setToast('Write a comment before submitting.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await call(`/posts/${p.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ comment_text: comment.trim() }),
      });
      setToast(
        created.status === 'approved'
          ? 'Comment published.'
          : 'Comment submitted and pending moderation.'
      );
      setComment('');
      load();
    } catch (err) {
      setToast(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const postTags = (p.post_tags || []).map((x) => x.tags).filter(Boolean);
  const extraMedia = (p.media || []).filter((m) => m.file_url !== p.featured_image);
  const wordCount = (p.content || '').replace(/<[^>]*>/g, '').trim().split(/\s+/).filter(Boolean).length;

  return (
    <Shell>
      <article className="article">
        <Link className="back-link" to="/blogs">
          ← All stories
        </Link>
        <p className="eyebrow">{p.categories?.name || 'JOURNAL'}</p>
        <h1>{p.title}</h1>
        <div className="article-by">
          <span className="author-avatar">
            {p.users?.profile_image ? (
              <img src={p.users.profile_image} alt={p.users.name} />
            ) : (
              p.users?.name?.[0] || 'I'
            )}
          </span>
          <div>
            <b>{p.users?.name}</b>
            <small>
              {new Date(p.published_at).toLocaleDateString('en', {
                month: 'long',
                day: 'numeric',
                year: 'numeric',
              })}{' '}
              · {Math.max(1, Math.ceil(wordCount / 220))} min read
            </small>
            {p.users?.bio && <small>{p.users.bio}</small>}
          </div>
          {p.users?.username && (
            <Link to={`/authors/${p.users.username}`} className="link-arrow">
              More by author <ArrowRight size={14} />
            </Link>
          )}
        </div>
        {p.featured_image && <img className="article-hero" src={p.featured_image} alt={p.title} />}
        <div
          className="article-content"
          dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(p.content) }}
        />

        {extraMedia.length > 0 && (
          <div className="article-media-gallery">
            {extraMedia.map((m) => (
              <figure key={m.id}>
                <img src={m.file_url} alt={m.caption || m.file_name} />
                {m.caption && <figcaption>{m.caption}</figcaption>}
              </figure>
            ))}
          </div>
        )}

        {postTags.length > 0 && (
          <div className="article-tags">
            {postTags.map((t) => (
              <Link key={t.id} to={`/blogs?tag=${t.slug}`} className="tag-pill">
                #{t.name}
              </Link>
            ))}
          </div>
        )}

        <div className="article-stats">
          <span>
            <Eye size={16} /> {p.views} views
          </span>
        </div>

        <section className="comments">
          <h2>Join the conversation</h2>
          {user ? (
            <form onSubmit={send}>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Share a thoughtful response…"
                required
              />
              <button className="btn btn-dark" disabled={submitting}>
                {submitting ? 'Submitting…' : 'Post comment'} <ArrowRight size={15} />
              </button>
            </form>
          ) : (
            <p>
              <Link to="/login">Log in</Link> to leave a comment.
            </p>
          )}

          {user && p.my_comments?.length > 0 && (
            <div style={{ marginBottom: 20 }}>
              <p className="eyebrow" style={{ marginTop: 12 }}>
                Your submitted comments on this story
              </p>
              {p.my_comments.map((mc) => (
                <div className="comment" key={`mine-${mc.id}`}>
                  <span className={`status ${mc.status}`}>{mc.status}</span>
                  <small>{new Date(mc.created_at).toLocaleString()}</small>
                  <p>{mc.comment_text}</p>
                  {mc.moderation_reason && <small>Note: {mc.moderation_reason}</small>}
                </div>
              ))}
            </div>
          )}

          {(p.comments || []).map((c) => (
            <div className="comment" key={c.id}>
              <b>{c.users?.name}</b>
              <small>{new Date(c.created_at).toLocaleDateString()}</small>
              <p>{c.comment_text}</p>
            </div>
          ))}
        </section>
      </article>
    </Shell>
  );
}

function Auth({ register = false }) {
  const { user, signin, setToast } = useApp();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const location = useLocation();
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const defaultRole = params.get('role') === 'author' ? 'author' : 'reader';

  useEffect(() => {
    setErr('');
    if (!register && (params.get('registered') === '1' || location.state?.registered)) {
      setNotice('Account created successfully. Sign in with your email or username.');
    } else {
      setNotice('');
    }
  }, [register, params, location.state]);

  if (user) {
    return <Navigate to={roleHome(user.role)} replace />;
  }

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setNotice('');
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      if (register) {
        const password = String(f.get('password') || '');
        const confirm = String(f.get('confirm') || '');
        if (password !== confirm) {
          throw new Error('Password and confirm password do not match.');
        }
        const payload = {
          name: String(f.get('name') || '').trim(),
          username: String(f.get('username') || '').trim(),
          email: String(f.get('email') || '').trim(),
          password,
          confirm,
          role: String(f.get('role') || 'reader'),
        };
        await registerAccount(payload);
        setToast('Account created. Sign in with your email or username.');
        nav('/login?registered=1', { state: { registered: true } });
      } else {
        const loggedUser = await signin(
          String(f.get('identity') || '').trim(),
          String(f.get('password') || '')
        );
        nav(roleHome(loggedUser.role));
      }
    } catch (error) {
      setErr(error.message || 'Could not connect. Make sure the API server is running.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell>
      <main className="auth-page">
        <div className="auth-card">
          <p className="eyebrow">{register ? 'YOUR NEXT CHAPTER' : 'WELCOME BACK'}</p>
          <h1>{register ? 'Join the conversation.' : 'Good to see you again.'}</h1>
          <p>
            {register
              ? 'Create an account and make room for good ideas.'
              : 'Sign in with your email or username.'}
          </p>
          {notice && (
            <p className="form-success" role="status">
              {notice}
            </p>
          )}
          <form key={register ? 'register-form' : 'login-form'} onSubmit={submit}>
            {register && (
              <>
                <label>
                  Full name
                  <input name="name" autoComplete="name" required maxLength="80" />
                </label>
                <label>
                  Username
                  <input
                    name="username"
                    autoComplete="username"
                    required
                    pattern="[A-Za-z0-9_-]{3,24}"
                    title="Use 3–24 letters, numbers, underscores, or hyphens."
                  />
                </label>
              </>
            )}
            <label>
              {register ? 'Email address' : 'Email or username'}
              <input
                name={register ? 'email' : 'identity'}
                type={register ? 'email' : 'text'}
                autoComplete={register ? 'email' : 'username'}
                required
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={register ? 'new-password' : 'current-password'}
                minLength={register ? 6 : 1}
                required
              />
            </label>
            {register && (
              <>
                <label>
                  Confirm password
                  <input
                    name="confirm"
                    type="password"
                    autoComplete="new-password"
                    minLength="6"
                    required
                  />
                </label>
                <label>
                  I want to join as
                  <select name="role" defaultValue={defaultRole}>
                    <option value="reader">Reader</option>
                    <option value="author">Author</option>
                  </select>
                </label>
                <p className="hint">Password must be at least 6 characters.</p>
              </>
            )}
            {err && (
              <p className="form-error" role="alert">
                {err}
              </p>
            )}
            <button className="btn btn-dark full" disabled={busy}>
              {busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}{' '}
              <ArrowRight size={16} />
            </button>
          </form>
          <p className="auth-switch">
            {register ? 'Already a member?' : 'New around here?'}{' '}
            <Link to={register ? '/login' : '/register'}>
              {register ? 'Sign in' : 'Create an account'}
            </Link>
          </p>
        </div>
        <div className="auth-art">
          <span>✳</span>
          <p>
            Words create
            <br />
            <em>connection.</em>
          </p>
        </div>
      </main>
    </Shell>
  );
}

function AuthorProfile() {
  const { username } = useParams();
  const { call } = useApp();
  const [a, setAuthor] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    call(`/authors/${username}`)
      .then(setAuthor)
      .catch(() => setAuthor(null))
      .finally(() => setLoading(false));
  }, [username]);

  return (
    <Shell>
      <main className="page-wrap">
        {loading ? (
          <div className="loading">Loading author…</div>
        ) : !a ? (
          <Empty title="Author not found" message="This author profile could not be found." />
        ) : (
          <>
            <div className="author-profile">
              <div className="author-avatar large">
                {a.profile_image ? <img src={a.profile_image} alt={a.name} /> : a.name[0]}
              </div>
              <p className="eyebrow">WRITER</p>
              <h1>{a.name}</h1>
              <p>@{a.username}</p>
              <p>{a.bio || 'A writer sharing ideas and stories.'}</p>
              {a.contact_details?.location && <p>{a.contact_details.location}</p>}
              {a.contact_details?.website && (
                <p>
                  <a href={a.contact_details.website} target="_blank" rel="noreferrer">
                    {a.contact_details.website}
                  </a>
                </p>
              )}
            </div>
            <h2>Published stories</h2>
            {a.posts?.length ? (
              <div className="post-grid three">
                {a.posts.map((p) => (
                  <Card key={p.id} p={{ ...p, users: a }} />
                ))}
              </div>
            ) : (
              <Empty title="No published stories yet" message="Check back soon for new stories." />
            )}
          </>
        )}
      </main>
    </Shell>
  );
}

function Empty({ title, message }) {
  return (
    <div className="empty">
      <span>✳</span>
      <h3>{title}</h3>
      <p>{message}</p>
    </div>
  );
}

const navItems = {
  author: [
    ['Dashboard', LayoutDashboard, '/author/dashboard'],
    ['My posts', FileText, '/author/posts'],
    ['Create post', Plus, '/author/posts/create'],
    ['Comments', MessageSquare, '/author/comments'],
    ['Categories', Tags, '/author/categories'],
    ['Tags', Tags, '/author/tags'],
    ['Analytics', BarChart3, '/author/analytics'],
    ['Media library', ImageIcon, '/author/media'],
    ['Notifications', Bell, '/author/notifications'],
    ['Profile', UserRound, '/author/profile'],
  ],
  administrator: [
    ['Dashboard', LayoutDashboard, '/admin/dashboard'],
    ['Users', Users, '/admin/users'],
    ['Posts', FileText, '/admin/posts'],
    ['Categories', Tags, '/admin/categories'],
    ['Tags', Tags, '/admin/tags'],
    ['Comment moderation', MessageSquare, '/admin/comments'],
    ['Analytics & reports', BarChart3, '/admin/analytics'],
    ['Notifications', Bell, '/admin/notifications'],
  ],
  reader: [
    ['Overview', LayoutDashboard, '/reader/dashboard'],
    ['Explore blogs', BookOpen, '/blogs'],
    ['My comments', MessageSquare, '/reader/comments'],
    ['Notifications', Bell, '/reader/notifications'],
    ['Profile', UserRound, '/reader/profile'],
  ],
};

function DashLayout({ children }) {
  const { user, signout } = useApp();
  const location = useLocation();
  const nav = useNavigate();
  const items = navItems[user.role] || [];

  const handleSignOut = async () => {
    await signout();
    nav('/login');
  };

  return (
    <div className="dashboard">
      <aside className="sidebar">
        <Link className="brand" to="/">
          <span className="brand-mark">i</span> ink<span className="amp">&</span>ideas
        </Link>
        <div className="side-user">
          <div className="author-avatar">
            {user.profile_image ? <img src={user.profile_image} alt={user.name} /> : user.name?.[0]}
          </div>
          <div>
            <b>{user.name}</b>
            <small>{user.role}</small>
          </div>
        </div>
        <nav>
          {items.map(([label, Icon, to]) => (
            <Link
              key={to}
              to={to}
              className={location.pathname === to ? 'active' : undefined}
            >
              <Icon size={17} />
              {label}
            </Link>
          ))}
        </nav>
        <button className="side-logout" onClick={handleSignOut}>
          <LogOut size={16} /> Sign out
        </button>
      </aside>
      <main className="dash-main">
        <div className="dash-top">
          <span>
            Workspace <ChevronRight size={14} /> {user.role}
          </span>
          <Link to="/">View website ↗</Link>
        </div>
        {children}
      </main>
    </div>
  );
}

function Dashboard({ role }) {
  const { user, call } = useApp();
  const [stats, setStats] = useState({});
  const [posts, setPosts] = useState([]);
  const [popular, setPopular] = useState([]);
  const [cats, setCats] = useState([]);
  const [activity, setActivity] = useState([]);
  const [myComments, setMyComments] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (role === 'administrator') {
      call('/admin/analytics').then(setStats).catch(() => {});
      call('/admin/posts').then(setPosts).catch(() => {});
    } else if (role === 'author') {
      call('/posts/mine').then(setPosts).catch(() => {});
      call('/author/analytics').then(setStats).catch(() => {});
      call('/activity').then(setActivity).catch(() => {});
    } else if (role === 'reader') {
      call('/posts?sort=latest&limit=6').then((x) => setPosts(x.items || [])).catch(() => {});
      call('/posts?sort=most-viewed&limit=6').then((x) => setPopular(x.items || [])).catch(() => {});
      call('/categories').then(setCats).catch(() => {});
      call('/comments/mine').then(setMyComments).catch(() => {});
      call('/me/notifications')
        .then((list) => setUnreadCount((list || []).filter((n) => !n.read_status).length))
        .catch(() => {});
    }
  }, [role]);

  const myposts = role === 'administrator' ? posts : posts.filter((p) => p.author_id === user.id);
  const count = (k) => stats[k] ?? 0;

  if (role === 'reader') {
    return (
      <DashLayout>
        <div className="dash-heading">
          <div>
            <p className="eyebrow">
              {new Date().toLocaleDateString('en', { weekday: 'long', month: 'long', day: 'numeric' })}
            </p>
            <h1>Welcome back, {user.name?.split(' ')[0]}.</h1>
            <p>Browse recent stories, popular reads, and categories curated for you.</p>
          </div>
          <Link className="btn btn-dark" to="/blogs">
            Explore all blogs <ArrowRight size={16} />
          </Link>
        </div>

        <div className="stat-grid">
          <Link to="/blogs" className="stat-card">
            <div>
              <span>Published stories</span>
              <BookOpen size={18} />
            </div>
            <strong>{posts.length}</strong>
            <small>Recent reads available</small>
          </Link>
          <Link to="/reader/comments" className="stat-card">
            <div>
              <span>My comments</span>
              <MessageSquare size={18} />
            </div>
            <strong>{myComments.length}</strong>
            <small>View statuses</small>
          </Link>
          <Link to="/reader/notifications" className="stat-card">
            <div>
              <span>Unread notifications</span>
              <Bell size={18} />
            </div>
            <strong>{unreadCount}</strong>
            <small>Account & comment alerts</small>
          </Link>
          <Link to="/reader/profile" className="stat-card">
            <div>
              <span>My profile</span>
              <UserRound size={18} />
            </div>
            <strong>@{user.username}</strong>
            <small>Manage profile & details</small>
          </Link>
        </div>

        <section className="reader-section">
          <div className="reader-section-head">
            <h2>Explore categories</h2>
            <Link className="link-arrow" to="/blogs">
              Filter in explore <ArrowRight size={15} />
            </Link>
          </div>
          {cats.length ? (
            <div className="category-chips" style={{ justifyContent: 'flex-start' }}>
              {cats.map((c) => (
                <Link key={c.id} to={`/blogs?category=${c.id}`} className="chip">
                  {c.name}
                  <ArrowRight size={14} />
                </Link>
              ))}
            </div>
          ) : (
            <p className="hint">Categories will appear here once created by authors.</p>
          )}
        </section>

        <section className="reader-section">
          <div className="reader-section-head">
            <h2>Recently published blogs</h2>
            <Link className="link-arrow" to="/blogs?sort=latest">
              View all <ArrowRight size={15} />
            </Link>
          </div>
          {posts.length ? (
            <div className="post-grid three">
              {posts.slice(0, 3).map((p) => (
                <Card key={p.id} p={p} />
              ))}
            </div>
          ) : (
            <Empty
              title="No published stories yet"
              message="Published stories from authors will appear here."
            />
          )}
        </section>

        <section className="reader-section">
          <div className="reader-section-head">
            <h2>Popular blogs</h2>
            <Link className="link-arrow" to="/blogs">
              Browse more <ArrowRight size={15} />
            </Link>
          </div>
          {popular.length ? (
            <div className="post-grid three">
              {popular.slice(0, 3).map((p) => (
                <Card key={`pop-${p.id}`} p={p} />
              ))}
            </div>
          ) : (
            <Empty title="No popular stories yet" message="Popular stories will appear as readers explore." />
          )}
        </section>
      </DashLayout>
    );
  }

  return (
    <DashLayout>
      <div className="dash-heading">
        <div>
          <p className="eyebrow">
            {new Date().toLocaleDateString('en', { weekday: 'long', month: 'long', day: 'numeric' })}
          </p>
          <h1>
            {role === 'administrator'
              ? 'A clear view of the whole picture.'
              : `Good to see you, ${user.name?.split(' ')[0]}.`}
          </h1>
          <p>
            {role === 'administrator'
              ? 'Your community, content, and conversations at a glance.'
              : 'Here’s what’s happening with your writing.'}
          </p>
        </div>
        {role !== 'reader' && (
          <Link to="/author/posts/create" className="btn btn-dark">
            <Plus size={17} /> New story
          </Link>
        )}
      </div>

      <div className={role === 'author' ? 'stat-grid six' : 'stat-grid'}>
        {(role === 'administrator'
          ? [
              ['Total users', count('users'), Users],
              ['All stories', count('posts'), FileText],
              ['Published', count('published'), Check],
              ['Pending comments', count('pending_comments'), MessageSquare],
            ]
          : [
              ['Total posts', stats.total_posts ?? myposts.length, FileText],
              ['Published posts', stats.published ?? myposts.filter((x) => x.status === 'published').length, Check],
              ['Draft posts', stats.drafts ?? myposts.filter((x) => x.status === 'draft').length, Edit3],
              ['Scheduled posts', stats.scheduled ?? myposts.filter((x) => x.status === 'scheduled').length, CalendarDays],
              ['Total views', stats.total_views ?? myposts.reduce((a, x) => a + (x.views || 0), 0), Eye],
              ['Total comments', stats.total_comments ?? 0, MessageSquare],
            ]
        ).map(([n, v, I]) => (
          <div className="stat-card" key={n}>
            <div>
              <span>{n}</span>
              <I size={18} />
            </div>
            <strong>{v}</strong>
            <small>{role === 'administrator' ? 'Across your community' : 'Live from database'}</small>
          </div>
        ))}
      </div>

      <div className={role === 'author' ? 'dash-split' : undefined}>
        <section className="dash-panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">CONTENT</p>
              <h2>{role === 'administrator' ? 'Recent posts' : 'Recent posts'}</h2>
            </div>
            <Link to={role === 'administrator' ? '/admin/posts' : '/author/posts'}>
              View all <ArrowRight size={15} />
            </Link>
          </div>
          {myposts.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Status</th>
                    <th>Views</th>
                    <th>Updated</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {myposts.slice(0, 8).map((p) => (
                    <tr key={p.id}>
                      <td>
                        <b>{p.title}</b>
                        <small>{p.categories?.name || 'Uncategorised'}</small>
                      </td>
                      <td>
                        <span className={`status ${p.status}`}>{p.status}</span>
                      </td>
                      <td>{p.views || 0}</td>
                      <td>{new Date(p.updated_at).toLocaleDateString()}</td>
                      <td>
                        <Link to={`/author/posts/${p.id}/edit`}>
                          <Edit3 size={16} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="Your writing space is ready"
              message="Create your first story and it will show up here."
            />
          )}
        </section>

        {role === 'author' && (
          <section className="dash-panel">
            <div className="panel-head">
              <div>
                <p className="eyebrow">ACTIVITY</p>
                <h2>Recent activity</h2>
              </div>
              <Link to="/author/notifications">
                Inbox <ArrowRight size={15} />
              </Link>
            </div>
            {activity.length ? (
              <div className="activity-list">
                {activity.slice(0, 10).map((a) => (
                  <div key={a.id}>
                    <span className="activity-dot" />
                    <div>
                      <b>{a.action.replace(/_/g, ' ')}</b>
                      <small>
                        {a.entity_type} · {new Date(a.created_at).toLocaleString()}
                      </small>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Empty title="No activity yet" message="Your writing and publishing actions will appear here." />
            )}
          </section>
        )}
      </div>
    </DashLayout>
  );
}

function Editor() {
  const { call, setToast } = useApp();
  const nav = useNavigate();
  const { id } = useParams();
  const editorRef = useRef(null);

  const [cats, setCats] = useState([]);
  const [tags, setTags] = useState([]);
  const [media, setMedia] = useState([]);
  const [caption, setCaption] = useState('');
  const [scheduleAt, setScheduleAt] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [post, setPost] = useState({
    title: '',
    content: '',
    excerpt: '',
    status: 'draft',
    featured_image: '',
    category_id: '',
    tags: [],
  });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    call('/categories').then(setCats).catch((e) => setToast(e.message));
    call('/tags').then(setTags).catch((e) => setToast(e.message));
  }, []);

  useEffect(() => {
    if (id) {
      call('/posts/mine')
        .then((x) => {
          const current = x.find((y) => y.id === id);
          if (current) {
            const loadedContent = current.content || '';
            setPost({
              ...current,
              category_id: current.category_id || '',
              featured_image: current.featured_image || '',
              excerpt: current.excerpt || '',
              tags: (current.post_tags || []).map((t) => t.tags?.id).filter(Boolean),
            });
            setScheduleAt(toLocalInputValue(current.scheduled_at));
            if (editorRef.current) {
              editorRef.current.innerHTML = DOMPurify.sanitize(loadedContent);
            }
          }
        })
        .catch((e) => setToast(e.message));
      call(`/media?post_id=${id}`).then(setMedia).catch(() => {});
    } else {
      setPost({
        title: '',
        content: '',
        excerpt: '',
        status: 'draft',
        featured_image: '',
        category_id: '',
        tags: [],
      });
      setScheduleAt('');
      setMedia([]);
      setCaption('');
      if (editorRef.current) editorRef.current.innerHTML = '';
    }
  }, [id]);

  const toggleTag = (tagId) => {
    setPost((cur) => {
      const exists = (cur.tags || []).includes(tagId);
      return {
        ...cur,
        tags: exists ? cur.tags.filter((x) => x !== tagId) : [...(cur.tags || []), tagId],
      };
    });
  };

  const getEditorHtml = () => editorRef.current?.innerHTML ?? post.content ?? '';

  const save = async (status) => {
    const currentHtml = getEditorHtml();
    const plain = currentHtml.replace(/<[^>]*>/g, '').trim();
    if (!post.title?.trim()) {
      setToast('Please enter a blog title.');
      return;
    }
    if (!plain && !currentHtml.includes('<img')) {
      setToast('Please write some blog content before saving.');
      return;
    }
    if (status === 'scheduled') {
      if (!scheduleAt || Number.isNaN(new Date(scheduleAt).getTime()) || new Date(scheduleAt) <= new Date()) {
        setToast('Please choose a future date and time to schedule.');
        return;
      }
    }

    setBusy(true);
    try {
      const payload = {
        title: post.title.trim(),
        content: currentHtml,
        excerpt: post.excerpt || '',
        category_id: post.category_id || null,
        featured_image: post.featured_image || null,
        tags: post.tags || [],
        status,
        scheduled_at: status === 'scheduled' && scheduleAt ? new Date(scheduleAt).toISOString() : null,
        media_ids: media.map((m) => m.id),
      };
      const saved = id
        ? await call(`/posts/${id}`, { method: 'PATCH', body: JSON.stringify(payload) })
        : await call('/posts', { method: 'POST', body: JSON.stringify(payload) });

      setPost((cur) => ({ ...cur, ...saved, content: currentHtml }));
      setToast(
        status === 'published'
          ? 'Story published.'
          : status === 'scheduled'
          ? 'Story scheduled.'
          : 'Draft saved.'
      );
      if (!id) nav(`/author/posts/${saved.id}/edit`, { replace: true });
    } catch (e) {
      setToast(e.message);
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setToast('Images must be smaller than 5 MB.');
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      return setToast('Choose a JPEG, PNG, WebP, or GIF image.');
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const item = await call('/upload', {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            contentType: file.type,
            base64: reader.result.split(',')[1],
            caption,
            post_id: id || null,
          }),
        });
        setMedia((current) => [item, ...current]);
        setPost((current) => ({
          ...current,
          featured_image: current.featured_image || item.file_url,
        }));
        setCaption('');
        setToast('Image uploaded. You can set it as featured or insert it into content.');
      } catch (e) {
        setToast(e.message);
      }
    };
    reader.readAsDataURL(file);
  };

  const insertMediaIntoBody = (m) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    const html = `<figure><img src="${m.file_url}" alt="${(m.caption || m.file_name || '').replace(
      /"/g,
      ''
    )}" />${m.caption ? `<figcaption>${m.caption}</figcaption>` : ''}</figure><p><br/></p>`;
    document.execCommand('insertHTML', false, html);
    setPost((cur) => ({ ...cur, content: editorRef.current.innerHTML }));
    setToast('Image inserted into post content.');
  };

  const removeMedia = async (m) => {
    if (!confirm('Remove this uploaded image?')) return;
    try {
      await call(`/media/${m.id}`, { method: 'DELETE' });
      setMedia((cur) => cur.filter((x) => x.id !== m.id));
      setPost((cur) => ({
        ...cur,
        featured_image: cur.featured_image === m.file_url ? '' : cur.featured_image,
      }));
      setToast('Media removed.');
    } catch (e) {
      setToast(e.message);
    }
  };

  const formatCmd = (cmd, val = null) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, val);
    if (editorRef.current) {
      setPost((cur) => ({ ...cur, content: editorRef.current.innerHTML }));
    }
  };

  const selectedCategoryName = cats.find((c) => c.id === post.category_id)?.name || 'JOURNAL';
  const selectedTagObjs = tags.filter((t) => (post.tags || []).includes(t.id));

  return (
    <DashLayout>
      <div className="dash-heading">
        <div>
          <p className="eyebrow">{id ? 'EDIT STORY' : 'STORY EDITOR'}</p>
          <h1>{id ? 'Shape your story.' : 'Give your idea a voice.'}</h1>
          <p>
            Status: <b>{post.status || 'draft'}</b> · Save as draft, preview, schedule, or publish now.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-light"
          onClick={() => {
            setPost((cur) => ({ ...cur, content: getEditorHtml() }));
            setPreviewOpen(true);
          }}
        >
          <Eye size={16} /> Preview
        </button>
      </div>

      <div className="editor-layout">
        <div className="editor-main">
          <input
            className="title-input"
            placeholder="A title that draws readers in…"
            value={post.title || ''}
            onChange={(e) => setPost({ ...post, title: e.target.value })}
          />
          <div className="editor-toolbar">
            <button type="button" onClick={() => formatCmd('bold')}>
              <b>B</b>
            </button>
            <button type="button" onClick={() => formatCmd('italic')}>
              <i>I</i>
            </button>
            <button type="button" onClick={() => formatCmd('formatBlock', 'h2')}>
              H2
            </button>
            <button type="button" onClick={() => formatCmd('insertUnorderedList')}>
              • List
            </button>
            <button type="button" onClick={() => formatCmd('formatBlock', 'blockquote')}>
              “ Quote
            </button>
          </div>
          <div
            ref={editorRef}
            className="content-editor"
            contentEditable
            suppressContentEditableWarning
            onInput={(e) => {
              const html = e.currentTarget.innerHTML;
              setPost((cur) => ({ ...cur, content: html }));
            }}
          />
          <textarea
            placeholder="A short excerpt (optional)"
            value={post.excerpt || ''}
            onChange={(e) => setPost({ ...post, excerpt: e.target.value })}
          />
          <div className="editor-actions">
            <button
              type="button"
              className="btn btn-light"
              onClick={() => save('draft')}
              disabled={busy}
            >
              Save draft
            </button>
            <button
              type="button"
              className="btn btn-light"
              onClick={() => save('scheduled')}
              disabled={busy}
            >
              Schedule
            </button>
            <button
              type="button"
              className="btn btn-dark"
              onClick={() => save('published')}
              disabled={busy}
            >
              Publish story <ArrowRight size={15} />
            </button>
          </div>
        </div>

        <aside className="editor-side">
          <h3>Story details</h3>
          <label>
            Category
            <select
              value={post.category_id || ''}
              onChange={(e) => setPost({ ...post, category_id: e.target.value })}
            >
              <option value="">Choose a category</option>
              {cats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <div style={{ marginBottom: 18 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: '#50534b' }}>Tags</span>
            <div className="tag-row">
              {tags.length ? (
                tags.map((t) => {
                  const active = (post.tags || []).includes(t.id);
                  return (
                    <button
                      type="button"
                      key={t.id}
                      className={active ? 'tag-pill active' : 'tag-pill'}
                      onClick={() => toggleTag(t.id)}
                    >
                      {active ? '✓ ' : '+ '}
                      {t.name}
                    </button>
                  );
                })
              ) : (
                <span className="hint">No tags yet. Create some in Tags.</span>
              )}
            </div>
          </div>

          <label>
            Schedule publication
            <input
              type="datetime-local"
              min={toLocalInputValue(new Date(Date.now() + 60_000))}
              value={scheduleAt}
              onChange={(e) => setScheduleAt(e.target.value)}
            />
          </label>

          <label>
            Media caption
            <input
              value={caption}
              maxLength="300"
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Describe this image"
            />
          </label>

          <label>
            Upload image
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={(e) => upload(e.target.files?.[0])}
            />
          </label>

          {post.featured_image && (
            <div style={{ marginBottom: 12 }}>
              <p className="hint" style={{ marginBottom: 6 }}>
                Featured image preview:
              </p>
              <img className="preview-img" src={post.featured_image} alt={caption || 'Featured image'} />
              <button
                type="button"
                className="mini-btn"
                style={{ marginTop: 6 }}
                onClick={() => setPost({ ...post, featured_image: '' })}
              >
                Clear featured image
              </button>
            </div>
          )}

          <p className="hint">JPEG, PNG, WebP or GIF · up to 5 MB.</p>

          {media.map((m) => (
            <div className="media-item-row" key={m.id}>
              <img src={m.file_url} alt={m.caption || m.file_name} />
              <div className="media-item-meta">
                <b>{m.caption || m.file_name}</b>
                <div className="media-item-actions">
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => setPost((cur) => ({ ...cur, featured_image: m.file_url }))}
                  >
                    Set featured
                  </button>
                  <button type="button" className="mini-btn" onClick={() => insertMediaIntoBody(m)}>
                    Insert
                  </button>
                  <button type="button" className="mini-btn danger" onClick={() => removeMedia(m)}>
                    Remove
                  </button>
                </div>
              </div>
            </div>
          ))}
        </aside>
      </div>

      {previewOpen && (
        <div className="modal-backdrop" onClick={() => setPreviewOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span className="eyebrow" style={{ margin: 0 }}>
                POST PREVIEW · {selectedCategoryName}
              </span>
              <button type="button" className="mini-btn" onClick={() => setPreviewOpen(false)}>
                <X size={14} /> Close
              </button>
            </div>
            <h1 style={{ fontFamily: 'var(--serif)', fontSize: 38, margin: '0 0 14px' }}>
              {post.title || 'Untitled story'}
            </h1>
            {post.excerpt && (
              <p style={{ color: '#6b6f66', fontSize: 15, marginBottom: 18 }}>{post.excerpt}</p>
            )}
            {post.featured_image && (
              <img className="article-hero" src={post.featured_image} alt={post.title} />
            )}
            <div
              className="article-content"
              dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(post.content || '<p></p>') }}
            />
            {selectedTagObjs.length > 0 && (
              <div className="article-tags">
                {selectedTagObjs.map((t) => (
                  <span key={t.id} className="tag-pill">
                    #{t.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </DashLayout>
  );
}

function PostsTable() {
  const { user, call, setToast } = useApp();
  const [rows, setRows] = useState([]);
  const [tab, setTab] = useState('all');

  const load = () =>
    call(user.role === 'administrator' ? '/admin/posts' : '/posts/mine')
      .then(setRows)
      .catch((e) => setToast(e.message));

  useEffect(() => {
    load();
  }, []);

  const del = async (p) => {
    if (!confirm(`Delete “${p.title}”? This cannot be undone.`)) return;
    try {
      await call(`/posts/${p.id}`, { method: 'DELETE' });
      setToast('Story deleted.');
      load();
    } catch (e) {
      setToast(e.message);
    }
  };

  const publishNow = async (p) => {
    try {
      await call(`/posts/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'published' }),
      });
      setToast(`“${p.title}” is now published.`);
      load();
    } catch (e) {
      setToast(e.message);
    }
  };

  const filtered = tab === 'all' ? rows : rows.filter((r) => r.status === tab);

  return (
    <DashLayout>
      <div className="dash-heading">
        <div>
          <p className="eyebrow">CONTENT</p>
          <h1>{user.role === 'administrator' ? 'All stories' : 'Your stories'}</h1>
          <p>Manage published stories, drafts, and scheduled posts.</p>
        </div>
        {user.role === 'author' && (
          <Link className="btn btn-dark" to="/author/posts/create">
            <Plus size={16} /> New story
          </Link>
        )}
      </div>

      <div className="filter-tabs">
        {[
          ['all', `All (${rows.length})`],
          ['published', `Published (${rows.filter((x) => x.status === 'published').length})`],
          ['draft', `Drafts (${rows.filter((x) => x.status === 'draft').length})`],
          ['scheduled', `Scheduled (${rows.filter((x) => x.status === 'scheduled').length})`],
        ].map(([k, label]) => (
          <button
            key={k}
            className={tab === k ? 'filter-tab active' : 'filter-tab'}
            onClick={() => setTab(k)}
          >
            {label}
          </button>
        ))}
      </div>

      <section className="dash-panel">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>Author</th>
                <th>Status</th>
                <th>Views</th>
                <th>Updated / Scheduled</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => (
                <tr key={p.id}>
                  <td>
                    <b>{p.title}</b>
                    <small>{p.categories?.name || 'No category'}</small>
                  </td>
                  <td>{p.users?.name || user.name}</td>
                  <td>
                    <span className={`status ${p.status}`}>{p.status}</span>
                  </td>
                  <td>{p.views || 0}</td>
                  <td>
                    {p.status === 'scheduled' && p.scheduled_at
                      ? `Scheduled: ${new Date(p.scheduled_at).toLocaleString()}`
                      : new Date(p.updated_at).toLocaleDateString()}
                  </td>
                  <td className="actions">
                    <Link to={`/author/posts/${p.id}/edit`} title="Edit">
                      <Edit3 size={16} />
                    </Link>
                    {p.status === 'published' && (
                      <Link to={`/blogs/${p.slug}`} title="View published post">
                        <Eye size={16} />
                      </Link>
                    )}
                    {p.status !== 'published' && (
                      <button type="button" className="mini-btn" onClick={() => publishNow(p)}>
                        Publish
                      </button>
                    )}
                    <button type="button" onClick={() => del(p)} title="Delete">
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length && (
            <Empty
              title="No stories in this view"
              message="Stories matching this filter will appear here."
            />
          )}
        </div>
      </section>
    </DashLayout>
  );
}

function Notifications() {
  const { call, setToast } = useApp();
  const [n, setN] = useState([]);

  useEffect(() => {
    call('/me/notifications').then(setN).catch(() => {});
  }, []);

  const readAll = async () => {
    try {
      await call('/me/notifications/read', { method: 'PATCH' });
      setN((cur) => cur.map((x) => ({ ...x, read_status: true })));
      setToast('All notifications marked as read.');
    } catch (e) {
      setToast(e.message);
    }
  };

  const readOne = async (id) => {
    try {
      await call(`/me/notifications/${id}/read`, { method: 'PATCH' });
      setN((cur) => cur.map((x) => (x.id === id ? { ...x, read_status: true } : x)));
    } catch (e) {
      setToast(e.message);
    }
  };

  return (
    <DashLayout>
      <div className="dash-heading">
        <div>
          <p className="eyebrow">YOUR INBOX</p>
          <h1>Notifications</h1>
          <p>Stay up to date with comments, publications, and account activity.</p>
        </div>
        <button className="btn btn-light" onClick={readAll} disabled={!n.some((x) => !x.read_status)}>
          Mark all read
        </button>
      </div>
      <div className="notify-list">
        {n.map((x) => (
          <div className={x.read_status ? 'notification' : 'notification unread'} key={x.id}>
            <span className="notify-icon">
              <Bell size={17} />
            </span>
            <div style={{ flex: 1 }}>
              <b>{x.title}</b>
              <p>{x.message}</p>
              <small>{new Date(x.created_at).toLocaleString()}</small>
            </div>
            {!x.read_status && (
              <button className="mini-btn" style={{ alignSelf: 'center' }} onClick={() => readOne(x.id)}>
                Mark read
              </button>
            )}
          </div>
        ))}
        {!n.length && (
          <Empty title="All quiet here" message="We'll let you know when something happens." />
        )}
      </div>
    </DashLayout>
  );
}

function AdminUsers() {
  const { call, setToast } = useApp();
  const [data, setData] = useState({ items: [] });
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');

  const load = () =>
    call(`/admin/users?q=${encodeURIComponent(q)}&role=${role}`)
      .then(setData)
      .catch((e) => setToast(e.message));

  useEffect(() => {
    load();
  }, [q, role]);

  const update = async (u, k, v) => {
    try {
      await call(`/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ [k]: v }) });
      load();
      setToast('Account updated.');
    } catch (e) {
      setToast(e.message);
    }
  };

  return (
    <DashLayout>
      <div className="dash-heading">
        <div>
          <p className="eyebrow">COMMUNITY</p>
          <h1>People make this place.</h1>
        </div>
      </div>
      <div className="filter-row">
        <input
          className="search-field"
          placeholder="Search name, username, email"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">All roles</option>
          {['reader', 'author', 'administrator'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      <section className="dash-panel table-scroll">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th>Joined</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((u) => (
              <tr key={u.id}>
                <td>
                  <b>{u.name}</b>
                  <small>@{u.username}</small>
                </td>
                <td>{u.email}</td>
                <td>
                  <select value={u.role} onChange={(e) => update(u, 'role', e.target.value)}>
                    {['reader', 'author', 'administrator'].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <button
                    className={`status ${u.account_status}`}
                    onClick={() =>
                      update(u, 'account_status', u.account_status === 'active' ? 'inactive' : 'active')
                    }
                  >
                    {u.account_status}
                  </button>
                </td>
                <td>{new Date(u.created_at).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </DashLayout>
  );
}

function AdminComments() {
  const { call, setToast, user } = useApp();
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('all');

  const load = () =>
    call(`/admin/comments?status=${filter}`)
      .then(setRows)
      .catch((e) => setToast(e.message));

  useEffect(() => {
    load();
  }, [filter]);

  const act = async (id, status) => {
    try {
      await call(`/admin/comments/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      load();
      setToast(`Comment ${status}.`);
    } catch (e) {
      setToast(e.message);
    }
  };

  const remove = async (id) => {
    if (!confirm('Remove this comment permanently?')) return;
    try {
      await call(`/admin/comments/${id}`, { method: 'DELETE' });
      load();
      setToast('Comment removed.');
    } catch (e) {
      setToast(e.message);
    }
  };

  return (
    <DashLayout>
      <div className="dash-heading">
        <div>
          <p className="eyebrow">COMMUNITY CARE</p>
          <h1>{user.role === 'administrator' ? 'Comment moderation' : 'Comments on your posts'}</h1>
          <p>Review, approve, hide, reject, or remove comments on your stories.</p>
        </div>
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">All statuses</option>
          {['pending', 'approved', 'hidden', 'rejected'].map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      </div>
      <div className="comment-admin">
        {rows.map((c) => (
          <div className="comment-card" key={c.id}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <b>{c.users?.name || 'Reader'}</b>
                <small>
                  {' '}
                  on {c.posts?.title || 'Post'} · {new Date(c.created_at).toLocaleString()}
                </small>
              </div>
              <span className={`status ${c.status}`}>{c.status}</span>
            </div>
            <p>{c.comment_text}</p>
            <div className="action-row">
              {c.status !== 'approved' && (
                <button onClick={() => act(c.id, 'approved')}>
                  <Check size={15} /> Approve
                </button>
              )}
              {c.status !== 'hidden' && <button onClick={() => act(c.id, 'hidden')}>Hide</button>}
              {c.status !== 'rejected' && <button onClick={() => act(c.id, 'rejected')}>Reject</button>}
              <button onClick={() => remove(c.id)}>
                <Trash2 size={15} /> Remove
              </button>
            </div>
          </div>
        ))}
        {!rows.length && (
          <Empty title="Nothing needs your attention" message="Comments in this view will appear here." />
        )}
      </div>
    </DashLayout>
  );
}

function AdminCategories() {
  const { call, setToast, user } = useApp();
  const [rows, setRows] = useState([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const isAdmin = user?.role === 'administrator';

  const load = () => call('/categories').then(setRows).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  const add = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setToast('Category name is required.');
    try {
      await call('/admin/categories', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), description: description.trim() }),
      });
      setName('');
      setDescription('');
      load();
      setToast('Category created.');
    } catch (e) {
      setToast(e.message);
    }
  };

  const edit = async (x) => {
    const nextName = prompt('Category name', x.name);
    if (nextName === null || !nextName.trim()) return;
    const nextDesc = prompt('Description', x.description || '');
    if (nextDesc === null) return;
    try {
      await call(`/admin/categories/${x.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: nextName.trim(), description: nextDesc }),
      });
      load();
      setToast('Category updated.');
    } catch (e) {
      setToast(e.message);
    }
  };

  const del = async (x) => {
    if (confirm(`Delete ${x.name}?`)) {
      try {
        await call(`/admin/categories/${x.id}`, { method: 'DELETE' });
        load();
        setToast('Category deleted.');
      } catch (e) {
        setToast(e.message);
      }
    }
  };

  return (
    <DashLayout>
      <div className="dash-heading">
        <div>
          <p className="eyebrow">ORGANIZE</p>
          <h1>Categories</h1>
          <p>Organize stories into clear topics for readers.</p>
        </div>
      </div>
      <form className="inline-form" onSubmit={add}>
        <input
          placeholder="Category name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <input
          placeholder="Short description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <button className="btn btn-dark">Add category</button>
      </form>
      <div className="category-admin">
        {rows.map((x) => (
          <div key={x.id}>
            <span>
              <b>{x.name}</b>
              <small>{x.description || `/${x.slug}`}</small>
            </span>
            {isAdmin && (
              <span className="actions" style={{ flexDirection: 'row' }}>
                <button onClick={() => edit(x)} aria-label={`Edit ${x.name}`}>
                  <Edit3 size={16} />
                </button>
                <button onClick={() => del(x)} aria-label={`Delete ${x.name}`}>
                  <Trash2 size={16} />
                </button>
              </span>
            )}
          </div>
        ))}
      </div>
    </DashLayout>
  );
}

function ProfilePage() {
  const { user, call, setUser, setToast } = useApp();
  const [profile, setProfile] = useState({ ...user, contact_details: user.contact_details || {} });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    call('/me')
      .then((x) => {
        setProfile(x);
        setUser(x);
        localStorage.setItem('cms-user', JSON.stringify(x));
      })
      .catch((e) => setToast(e.message));
  }, []);

  const save = async (e) => {
    e.preventDefault();
    if (!profile.name?.trim()) return setToast('Name is required.');
    setBusy(true);
    try {
      const next = await call('/me', {
        method: 'PATCH',
        body: JSON.stringify({
          name: profile.name.trim(),
          bio: profile.bio || '',
          profile_image: profile.profile_image || null,
          contact_details: profile.contact_details || {},
        }),
      });
      setProfile(next);
      setUser(next);
      localStorage.setItem('cms-user', JSON.stringify(next));
      setToast('Profile updated.');
    } catch (e) {
      setToast(e.message);
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setToast('Images must be smaller than 5 MB.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setToast('Choose a JPEG, PNG, WebP, or GIF image.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const item = await call('/upload', {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            contentType: file.type,
            base64: reader.result.split(',')[1],
            caption: 'Profile image',
          }),
        });
        const next = await call('/me', {
          method: 'PATCH',
          body: JSON.stringify({ profile_image: item.file_url }),
        });
        setProfile(next);
        setUser(next);
        localStorage.setItem('cms-user', JSON.stringify(next));
        setToast('Profile image saved.');
      } catch (e) {
        setToast(e.message);
      }
    };
    reader.readAsDataURL(file);
  };

  const contact = profile.contact_details || {};

  return (
    <DashLayout>
      <div className="dash-heading">
        <div>
          <p className="eyebrow">YOUR ACCOUNT</p>
          <h1>Profile</h1>
          <p>Update your name, bio, profile picture, and contact information.</p>
        </div>
      </div>
      <form className="profile-form dash-panel" onSubmit={save}>
        <div className="profile-image-row">
          <div className="author-avatar large" style={{ margin: 0 }}>
            {profile.profile_image ? (
              <img src={profile.profile_image} alt="Profile" />
            ) : (
              profile.name?.[0]
            )}
          </div>
          <label>
            Profile picture
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={(e) => upload(e.target.files?.[0])}
            />
          </label>
        </div>
        <label>
          Full name
          <input
            value={profile.name || ''}
            maxLength="80"
            required
            onChange={(e) => setProfile({ ...profile, name: e.target.value })}
          />
        </label>
        <label>
          Username
          <input value={profile.username || ''} disabled />
        </label>
        <label>
          Email
          <input value={profile.email || ''} disabled />
        </label>
        <label>
          Bio
          <textarea
            maxLength="1000"
            value={profile.bio || ''}
            onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
          />
        </label>
        <label>
          Phone
          <input
            value={contact.phone || ''}
            onChange={(e) =>
              setProfile({ ...profile, contact_details: { ...contact, phone: e.target.value } })
            }
          />
        </label>
        <label>
          Website
          <input
            type="url"
            placeholder="https://example.com"
            value={contact.website || ''}
            onChange={(e) =>
              setProfile({ ...profile, contact_details: { ...contact, website: e.target.value } })
            }
          />
        </label>
        <label>
          Location
          <input
            value={contact.location || ''}
            onChange={(e) =>
              setProfile({ ...profile, contact_details: { ...contact, location: e.target.value } })
            }
          />
        </label>
        <button className="btn btn-dark" disabled={busy}>
          {busy ? 'Saving…' : 'Save profile'}
        </button>
      </form>
    </DashLayout>
  );
}

function AuthorAnalytics() {
  const { call, setToast } = useApp();
  const [data, setData] = useState({ posts: [], most_viewed: [], engagement: [] });

  useEffect(() => {
    call('/author/analytics')
      .then(setData)
      .catch((e) => setToast(e.message));
  }, []);

  return (
    <DashLayout>
      <div className="dash-heading">
        <div>
          <p className="eyebrow">YOUR WRITING</p>
          <h1>Analytics</h1>
          <p>Live totals calculated from your posts, recorded views, and comments.</p>
        </div>
      </div>

      <div className="stat-grid six">
        {[
          ['Total posts', data.total_posts || 0],
          ['Published posts', data.published || 0],
          ['Drafts', data.drafts || 0],
          ['Scheduled posts', data.scheduled || 0],
          ['Total views', data.total_views || 0],
          ['Total comments', data.total_comments || 0],
        ].map(([label, value]) => (
          <div className="stat-card" key={label}>
            <div>
              <span>{label}</span>
            </div>
            <strong>{value}</strong>
            <small>From the database</small>
          </div>
        ))}
      </div>

      <div className="dash-split">
        <section className="dash-panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">ENGAGEMENT</p>
              <h2>Views & comments by post</h2>
            </div>
          </div>
          {data.engagement?.length ? (
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.engagement}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eceee6" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="views" fill="#8fa058" name="Views" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="comments" fill="#242720" name="Comments" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <Empty title="No engagement data yet" message="Create posts to track views and comments." />
          )}
        </section>

        <section className="dash-panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">TOP STORIES</p>
              <h2>Most viewed posts</h2>
            </div>
          </div>
          {data.most_viewed?.length ? (
            <div className="activity-list">
              {data.most_viewed.map((p) => (
                <div key={p.id}>
                  <span className="activity-dot" />
                  <div style={{ flex: 1 }}>
                    <b>{p.title}</b>
                    <small>
                      {p.views || 0} views · {p.comments_count || 0} comments · {p.status}
                    </small>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Empty title="No posts yet" message="Your top viewed posts will appear here." />
          )}
        </section>
      </div>

      <section className="dash-panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">DETAILS</p>
            <h2>Post performance</h2>
          </div>
        </div>
        {data.posts?.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Story</th>
                  <th>Status</th>
                  <th>Views</th>
                  <th>Comments</th>
                  <th>Last updated</th>
                </tr>
              </thead>
              <tbody>
                {data.posts.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.status === 'published' ? (
                        <Link to={`/blogs/${p.slug}`}>
                          <b>{p.title}</b>
                        </Link>
                      ) : (
                        <b>{p.title}</b>
                      )}
                    </td>
                    <td>
                      <span className={`status ${p.status}`}>{p.status}</span>
                    </td>
                    <td>{p.views || 0}</td>
                    <td>{p.comments_count || 0}</td>
                    <td>{new Date(p.updated_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No stories yet"
            message="Create or publish a post to see its performance here."
          />
        )}
      </section>
    </DashLayout>
  );
}

function MyComments() {
  const { call, setToast } = useApp();
  const [rows, setRows] = useState([]);

  useEffect(() => {
    call('/comments/mine').then(setRows).catch((e) => setToast(e.message));
  }, []);

  return (
    <DashLayout>
      <div className="dash-heading">
        <div>
          <p className="eyebrow">YOUR ACTIVITY</p>
          <h1>My comments</h1>
          <p>See whether each comment is pending, approved, hidden, or rejected.</p>
        </div>
      </div>
      <div className="comment-admin">
        {rows.map((c) => (
          <article className="comment-card" key={c.id}>
            <span className={`status ${c.status}`}>{c.status}</span>
            <p>{c.comment_text}</p>
            <small>
              On{' '}
              {c.posts?.slug ? (
                <Link to={`/blogs/${c.posts.slug}`} style={{ textDecoration: 'underline' }}>
                  {c.posts.title}
                </Link>
              ) : (
                c.posts?.title || 'a post'
              )}{' '}
              · {new Date(c.created_at).toLocaleString()}
            </small>
            {c.moderation_reason && <p className="hint">Moderator note: {c.moderation_reason}</p>}
          </article>
        ))}
        {!rows.length && (
          <Empty
            title="No comments yet"
            message="Comments you submit will appear here with their current status."
          />
        )}
      </div>
    </DashLayout>
  );
}

function MediaLibrary() {
  const { call, setToast } = useApp();
  const [items, setItems] = useState([]);
  const [caption, setCaption] = useState('');

  const load = () => call('/media').then(setItems).catch((e) => setToast(e.message));
  useEffect(() => {
    load();
  }, []);

  const upload = async (file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setToast('Images must be smaller than 5 MB.');
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      return setToast('Choose a JPEG, PNG, WebP, or GIF image.');
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await call('/upload', {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            contentType: file.type,
            base64: reader.result.split(',')[1],
            caption,
          }),
        });
        setCaption('');
        setToast('Image uploaded to media library.');
        load();
      } catch (e) {
        setToast(e.message);
      }
    };
    reader.readAsDataURL(file);
  };

  const remove = async (m) => {
    if (!confirm(`Delete “${m.caption || m.file_name}”?`)) return;
    try {
      await call(`/media/${m.id}`, { method: 'DELETE' });
      setToast('Media deleted.');
      load();
    } catch (e) {
      setToast(e.message);
    }
  };

  const copyUrl = async (url) => {
    try {
      await navigator.clipboard.writeText(url);
      setToast('Image URL copied.');
    } catch {
      setToast('Copy failed.');
    }
  };

  return (
    <DashLayout>
      <div className="dash-heading">
        <div>
          <p className="eyebrow">YOUR FILES</p>
          <h1>Media library</h1>
          <p>Upload images, add captions, copy links, or remove unused files.</p>
        </div>
      </div>

      <div className="inline-form">
        <input
          placeholder="Optional caption for new upload"
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
        />
        <label className="btn btn-dark" style={{ cursor: 'pointer' }}>
          <Plus size={15} /> Upload image
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            style={{ display: 'none' }}
            onChange={(e) => upload(e.target.files?.[0])}
          />
        </label>
      </div>

      {items.length ? (
        <div className="post-grid three">
          {items.map((m) => (
            <article className="post-card media-card" key={m.id}>
              <a href={m.file_url} target="_blank" rel="noreferrer">
                <img src={m.file_url} alt={m.caption || m.file_name} />
              </a>
              <div className="card-body">
                <b>{m.caption || m.file_name}</b>
                <p>
                  {m.file_type} · {(m.file_size / 1024).toFixed(0)} KB
                </p>
                <small>{m.post_id ? 'Attached to post' : 'Unattached media'}</small>
                <div className="media-item-actions" style={{ marginTop: 10 }}>
                  <button type="button" className="mini-btn" onClick={() => copyUrl(m.file_url)}>
                    <Copy size={11} /> Copy URL
                  </button>
                  <button type="button" className="mini-btn danger" onClick={() => remove(m)}>
                    <Trash2 size={11} /> Delete
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <Empty title="No media uploaded" message="Uploaded images will appear here." />
      )}
    </DashLayout>
  );
}

function ReportsPage() {
  const { call, setToast } = useApp();
  const [type, setType] = useState('posts');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [rows, setRows] = useState([]);
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => call('/admin/reports').then(setRows).catch((e) => setToast(e.message));
  useEffect(() => {
    load();
  }, []);

  const generate = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const item = await call('/admin/reports', {
        method: 'POST',
        body: JSON.stringify({ report_type: type, start_date: start || null, end_date: end || null }),
      });
      setReport(item);
      await load();
      setToast(`Report generated from ${item.details?.total ?? 0} database records.`);
    } catch (e) {
      setToast(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <DashLayout>
      <div className="dash-heading">
        <div>
          <p className="eyebrow">ADMINISTRATION</p>
          <h1>Reports</h1>
          <p>Generate reports from stored user, post, comment, and activity data.</p>
        </div>
      </div>
      <form className="report-form dash-panel" onSubmit={generate}>
        <label>
          Report type
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {[
              ['users', 'Users'],
              ['posts', 'Posts'],
              ['comments', 'Comments'],
              ['activity', 'Content activity'],
              ['engagement', 'Engagement'],
              ['categories', 'Categories'],
            ].map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Start date
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label>
          End date
          <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <button className="btn btn-dark" disabled={busy}>
          {busy ? 'Generating…' : 'Generate report'}
        </button>
      </form>
      {report && (
        <section className="dash-panel report-result">
          <h2>Generated report</h2>
          <p>
            <b>{report.report_type}</b> · {report.details?.total ?? 0} records ·{' '}
            {new Date(report.generated_at).toLocaleString()}
          </p>
          <pre className="data-pre">{JSON.stringify(report.details?.rows || [], null, 2)}</pre>
        </section>
      )}
      <section className="dash-panel">
        <h2>Saved reports</h2>
        {rows.map((r) => (
          <button className="report-row" key={r.id} onClick={() => setReport(r)}>
            <span>
              <b>{r.report_type}</b>
              <small>
                {r.start_date || 'All time'} – {r.end_date || 'today'} · {r.details?.total ?? 0} records
              </small>
            </span>
            <small>{new Date(r.generated_at).toLocaleString()}</small>
          </button>
        ))}
        {!rows.length && (
          <Empty
            title="No reports generated"
            message="Choose a report type above to create one from the database."
          />
        )}
      </section>
    </DashLayout>
  );
}

function About() {
  return (
    <Shell>
      <main className="about-page">
        <p className="eyebrow">OUR LITTLE CORNER</p>
        <h1>
          For words that
          <br />
          <em>stay with you.</em>
        </h1>
        <p>
          Ink & Ideas is a home for people who believe a good story can make the world feel a little wider.
          Read slowly. Write bravely. Find your people.
        </p>
        <Link to="/blogs" className="btn btn-dark">
          Explore the journal <ArrowRight size={16} />
        </Link>
      </main>
    </Shell>
  );
}

function TagPage() {
  const { call, setToast, user } = useApp();
  return (
    <DashLayout>
      <TagAdmin call={call} setToast={setToast} user={user} />
    </DashLayout>
  );
}

function App() {
  return (
    <Provider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/blogs" element={<Explore />} />
          <Route path="/blogs/:slug" element={<Article />} />
          <Route path="/authors/:username" element={<AuthorProfile />} />
          <Route path="/about" element={<About />} />
          <Route path="/login" element={<Auth />} />
          <Route path="/register" element={<Auth register />} />

          <Route
            path="/reader/dashboard"
            element={
              <Protected roles={['reader']}>
                <Dashboard role="reader" />
              </Protected>
            }
          />
          <Route
            path="/reader/comments"
            element={
              <Protected roles={['reader']}>
                <MyComments />
              </Protected>
            }
          />
          <Route
            path="/reader/notifications"
            element={
              <Protected roles={['reader']}>
                <Notifications />
              </Protected>
            }
          />
          <Route
            path="/reader/profile"
            element={
              <Protected roles={['reader']}>
                <ProfilePage />
              </Protected>
            }
          />

          <Route
            path="/author/dashboard"
            element={
              <Protected roles={['author']}>
                <Dashboard role="author" />
              </Protected>
            }
          />
          <Route
            path="/author/posts"
            element={
              <Protected roles={['author']}>
                <PostsTable />
              </Protected>
            }
          />
          <Route
            path="/author/posts/create"
            element={
              <Protected roles={['author']}>
                <Editor />
              </Protected>
            }
          />
          <Route
            path="/author/posts/:id/edit"
            element={
              <Protected roles={['author', 'administrator']}>
                <Editor />
              </Protected>
            }
          />
          <Route
            path="/author/categories"
            element={
              <Protected roles={['author']}>
                <AdminCategories />
              </Protected>
            }
          />
          <Route
            path="/author/tags"
            element={
              <Protected roles={['author']}>
                <TagPage />
              </Protected>
            }
          />
          <Route
            path="/author/comments"
            element={
              <Protected roles={['author']}>
                <AdminComments />
              </Protected>
            }
          />
          <Route
            path="/author/media"
            element={
              <Protected roles={['author']}>
                <MediaLibrary />
              </Protected>
            }
          />
          <Route
            path="/author/analytics"
            element={
              <Protected roles={['author']}>
                <AuthorAnalytics />
              </Protected>
            }
          />
          <Route
            path="/author/notifications"
            element={
              <Protected roles={['author']}>
                <Notifications />
              </Protected>
            }
          />
          <Route
            path="/author/profile"
            element={
              <Protected roles={['author']}>
                <ProfilePage />
              </Protected>
            }
          />

          <Route
            path="/admin/dashboard"
            element={
              <Protected roles={['administrator']}>
                <Dashboard role="administrator" />
              </Protected>
            }
          />
          <Route
            path="/admin/users"
            element={
              <Protected roles={['administrator']}>
                <AdminUsers />
              </Protected>
            }
          />
          <Route
            path="/admin/posts"
            element={
              <Protected roles={['administrator']}>
                <PostsTable />
              </Protected>
            }
          />
          <Route
            path="/admin/comments"
            element={
              <Protected roles={['administrator']}>
                <AdminComments />
              </Protected>
            }
          />
          <Route
            path="/admin/categories"
            element={
              <Protected roles={['administrator']}>
                <AdminCategories />
              </Protected>
            }
          />
          <Route
            path="/admin/tags"
            element={
              <Protected roles={['administrator']}>
                <TagPage />
              </Protected>
            }
          />
          <Route
            path="/admin/analytics"
            element={
              <Protected roles={['administrator']}>
                <ReportsPage />
              </Protected>
            }
          />
          <Route
            path="/admin/notifications"
            element={
              <Protected roles={['administrator']}>
                <Notifications />
              </Protected>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </Provider>
  );
}

createRoot(document.getElementById('root')).render(<App />);
