import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Edit3 } from 'lucide-react';

export default function TagAdmin({ call, setToast, user }) {
  const [rows, setRows] = useState([]);
  const [name, setName] = useState('');
  const isAdmin = user?.role === 'administrator';

  const load = () => call('/tags').then(setRows).catch((e) => setToast(e.message));
  useEffect(() => {
    load();
  }, []);

  const add = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setToast('Tag name is required.');
    try {
      await call('/admin/tags', { method: 'POST', body: JSON.stringify({ name: name.trim() }) });
      setName('');
      load();
      setToast('Tag created.');
    } catch (e) {
      setToast(e.message);
    }
  };

  const edit = async (t) => {
    const next = prompt('Tag name', t.name);
    if (next === null || !next.trim()) return;
    try {
      await call(`/admin/tags/${t.id}`, { method: 'PATCH', body: JSON.stringify({ name: next.trim() }) });
      load();
      setToast('Tag updated.');
    } catch (e) {
      setToast(e.message);
    }
  };

  const remove = async (t) => {
    if (confirm(`Delete tag “${t.name}”?`)) {
      try {
        await call(`/admin/tags/${t.id}`, { method: 'DELETE' });
        load();
        setToast('Tag deleted.');
      } catch (e) {
        setToast(e.message);
      }
    }
  };

  return (
    <>
      <div className="dash-heading">
        <div>
          <p className="eyebrow">ORGANIZE</p>
          <h1>Tags</h1>
          <p>Give readers more ways to find a story.</p>
        </div>
      </div>
      <form className="inline-form" onSubmit={add}>
        <input
          placeholder="Tag name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <button className="btn btn-dark">
          <Plus size={15} /> Add tag
        </button>
      </form>
      <div className="category-admin">
        {rows.map((t) => (
          <div key={t.id}>
            <span>
              <b>{t.name}</b>
              <small>/{t.slug}</small>
            </span>
            {isAdmin && (
              <span className="actions" style={{ flexDirection: 'row' }}>
                <button onClick={() => edit(t)} aria-label={`Edit ${t.name}`}>
                  <Edit3 size={16} />
                </button>
                <button onClick={() => remove(t)} aria-label={`Delete ${t.name}`}>
                  <Trash2 size={16} />
                </button>
              </span>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
